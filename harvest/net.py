# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Requests to the OpenAlex API, shared by harvest.py and scan.py.

Temporary problems (429, 5xx, lost connections, cut-off answers) are tried again after a
growing wait. Problems that waiting cannot fix (400, 401, 403, 404) stop the run at once.
The API key is removed from every message.
"""
import datetime, email.utils, http.client, json, os, random, sys, time
import urllib.error, urllib.parse, urllib.request

API = "https://api.openalex.org/"
API_KEY = os.environ.get("OPENALEX_API_KEY", "")
USER_AGENT = "NigeriaKnowledgeIndex (+https://ngki.org)"
ATTEMPTS = 6
FIRST_WAIT, LONGEST_WAIT = 2, 60  # seconds
LONGEST_RETRY_AFTER = 300  # seconds; if the server asks for more, stop


def encode(value):
    """A value as it appears in a request address; the characters OpenAlex filters use stay readable."""
    return urllib.parse.quote_plus(str(value), safe=":,|<>/")


def mask(text):
    """Text with the API key replaced, in its plain and URL-encoded forms."""
    text = str(text)
    if API_KEY:
        for form in (API_KEY, encode(API_KEY), urllib.parse.quote(API_KEY), urllib.parse.quote_plus(API_KEY)):
            text = text.replace(form, "***")
    return text


def retry_after(value):
    """Seconds asked for by a Retry-After header (a number or a date), or None."""
    if not value:
        return None
    try:
        return max(0.0, float(int(value)))
    except ValueError:
        pass
    try:
        when = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=datetime.timezone.utc)
    return max(0.0, (when - datetime.datetime.now(datetime.timezone.utc)).total_seconds())


def backoff(attempt):
    """Wait before the next try: doubles each time up to LONGEST_WAIT, with a random part."""
    wait = min(LONGEST_WAIT, FIRST_WAIT * 2 ** attempt)
    return wait / 2 + random.uniform(0, wait / 2)


def get(params, entity="works", timeout=90):
    """The decoded JSON answer to one API request, or SystemExit if it cannot be had."""
    url = API + entity + "?" + "&".join(f"{k}={encode(v)}" for k, v in params.items())  # shown in messages
    request = urllib.request.Request(url + (f"&api_key={encode(API_KEY)}" if API_KEY else ""),
                                     headers={"User-Agent": USER_AGENT})
    for attempt in range(ATTEMPTS):
        asked = None
        try:
            with urllib.request.urlopen(request, timeout=timeout) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            problem = f"HTTP {e.code}"
            if e.code != 429 and e.code < 500:
                raise SystemExit(mask(f"download failed: {problem}, not tried again: {url}")) from None
            asked = retry_after(e.headers.get("Retry-After") if e.headers else None)
        except (OSError, http.client.HTTPException, ValueError) as e:
            problem = f"{type(e).__name__}: {e}"
        if asked is not None and asked > LONGEST_RETRY_AFTER:
            raise SystemExit(mask(f"download failed: {problem}, the server asks to wait {asked:.0f} seconds: {url}"))
        if attempt + 1 < ATTEMPTS:
            wait = max(asked or 0, backoff(attempt))
            print(mask(f"try {attempt + 1} of {ATTEMPTS} failed ({problem}); next try in {wait:.0f} seconds"), file=sys.stderr)
            time.sleep(wait)
    raise SystemExit(mask(f"download failed after {ATTEMPTS} tries ({problem}): {url}"))
