# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Tests for harvest/net.py. No network access is needed and no real waiting happens."""
import contextlib, datetime, email.message, email.utils, http.client, io, os, sys, unittest, urllib.error
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "harvest"))
import net  # noqa: E402

KEY = "secret/key+1"


def http_error(code, wait=None):
    headers = email.message.Message()
    if wait is not None:
        headers["Retry-After"] = wait
    return urllib.error.HTTPError("https://api.openalex.org/works?api_key=" + KEY, code, "problem " + KEY, headers, None)


class Get(unittest.TestCase):
    def call(self, *answers):
        """Run net.get against a list of answers; returns (result or SystemExit, number of requests, waits, log)."""
        self.requests = []

        def urlopen(request, timeout):
            self.requests.append(request)
            answer = answers[min(len(self.requests), len(answers)) - 1]
            if isinstance(answer, Exception):
                raise answer
            return contextlib.closing(io.BytesIO(answer))

        log = io.StringIO()
        with mock.patch("urllib.request.urlopen", urlopen), mock.patch("time.sleep") as sleep, \
                mock.patch.object(net, "API_KEY", KEY), contextlib.redirect_stderr(log):
            try:
                result = net.get({"filter": "a:b"})
            except SystemExit as e:
                result = e
        return result, len(self.requests), [c.args[0] for c in sleep.call_args_list], log.getvalue()

    def test_success_needs_one_request(self):
        self.assertEqual(self.call(b'{"a": 1}')[:3], ({"a": 1}, 1, []))

    def test_temporary_problems_are_tried_again(self):
        for problem in (http_error(429), http_error(500), http_error(503), urllib.error.URLError("no route"),
                        TimeoutError(), ConnectionResetError(), http.client.IncompleteRead(b""), b'{"cut'):
            with self.subTest(problem=problem):
                result, n, waits, _ = self.call(problem, b'{"a": 1}')
                self.assertEqual((result, n, len(waits)), ({"a": 1}, 2, 1))

    def test_permanent_problems_stop_at_once(self):
        for code in (400, 401, 403, 404):
            with self.subTest(code=code):
                result, n, waits, _ = self.call(http_error(code))
                self.assertIsInstance(result, SystemExit)
                self.assertEqual((n, waits), (1, []))

    def test_gives_up_after_the_last_try(self):
        result, n, waits, _ = self.call(http_error(503))
        self.assertIsInstance(result, SystemExit)
        self.assertEqual((n, len(waits)), (net.ATTEMPTS, net.ATTEMPTS - 1))

    def test_waits_as_long_as_the_server_asks(self):
        self.assertEqual(self.call(http_error(429, "120"), b"{}")[2], [120])

    def test_stops_if_the_server_asks_for_too_long(self):
        result, n, waits, _ = self.call(http_error(429, "7200"))
        self.assertIsInstance(result, SystemExit)
        self.assertEqual((n, waits), (1, []))

    def test_key_is_sent_but_never_shown(self):
        for problem in (http_error(503), http_error(403), http_error(429, "7200"), urllib.error.URLError("lost " + KEY)):
            with self.subTest(problem=problem):
                result, _, _, log = self.call(problem)
                self.assertIn("api_key=", self.requests[0].full_url)
                for form in (KEY, "secret%2Fkey%2B1", "secret/key%2B1"):
                    self.assertNotIn(form, str(result) + log)

    def test_names_the_project_without_an_email_address(self):
        self.call(b"{}")
        self.assertEqual(self.requests[0].get_header("User-agent"), "NigeriaKnowledgeIndex (+https://ngki.org)")


class Waits(unittest.TestCase):
    def test_backoff_grows_and_is_capped(self):
        for attempt, longest in enumerate([2, 4, 8, 16, 32, 60, 60]):
            for _ in range(50):
                self.assertTrue(longest / 2 <= net.backoff(attempt) <= longest)

    def test_retry_after_date(self):
        later = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=90)
        self.assertAlmostEqual(net.retry_after(email.utils.format_datetime(later, usegmt=True)), 90, delta=3)

    def test_retry_after_unusable(self):
        for value in (None, "", "soon"):
            self.assertIsNone(net.retry_after(value))


if __name__ == "__main__":
    unittest.main()
