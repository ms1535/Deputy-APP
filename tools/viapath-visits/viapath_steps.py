"""
The ViaPath-specific part: what the login page looks like, and the clicks that export the
visit report. Everything else is in get_visits.py.

export_report() is the recording made on the E5 post PC (2026-09-26) with 2-record.bat:
Reports > Visitation Schedule > housing E5 > Create > Generated Report Link, which opens the
PDF in a new tab. No date is set -- the report's own default is used.

ViaPath is an ExtJS site, and some boxes have only generated ids (#ext-comp-1045,
#ext-gen112). Those are stable while ViaPath's screens stay the same; if ViaPath updates its
site and a run fails on one of them, record again with 2-record.bat.
"""

REPORT_TIMEOUT_MS = 120000     # "Create" can take a while on a busy day


class NotSetUp(Exception):
    pass


def is_login_page(page):
    """True when ViaPath is showing its sign-in form rather than the app."""
    try:
        return page.locator('input[type="password"]').first.is_visible(timeout=2000)
    except Exception:
        return False


def log_in(page, username, password):
    """ViaPath Command's sign-in box: Username, Password, and a Log in button. Clicks the
    button rather than pressing Enter, and waits for the form to go away."""
    pw_box = page.locator('input[type="password"]:visible').first
    user_box = page.locator(
        'input:visible:not([type="password"]):not([type="hidden"]):not([type="checkbox"])'
        ':not([type="radio"]):not([type="submit"]):not([type="button"])').first
    user_box.fill(username)
    pw_box.fill(password)
    button = page.get_by_role('button', name='Log in')
    if button.count():
        button.first.click()
    else:
        pw_box.press('Enter')
    try:
        page.locator('input[type="password"]').first.wait_for(state='hidden', timeout=30000)
    except Exception:
        pass                      # get_visits.py looks at what is on the screen and says why
    page.wait_for_load_state('networkidle', timeout=30000)


def export_report(page, day, grab_pdf):
    """Starts on the ViaPath app page (report_url in settings.ini), signed in. Returns the
    PDF's bytes. `day` is not used: the report opens on its own default date."""
    page.locator('a').filter(has_text='Reports').click()
    page.get_by_role('link', name='Visitation Schedule').click()
    page.locator('#housingType1').check()
    page.wait_for_load_state('networkidle', timeout=30000)
    # The recording reloaded the app page at this point; ViaPath keeps the chosen report in
    # the session, so the report form comes back up.
    page.goto('https://franklinoh.gtlvisitme.com/Visitation/app')
    page.wait_for_load_state('networkidle', timeout=30000)

    housing = page.locator('#ext-comp-1045')
    housing.click()
    housing.fill('e5')
    housing.press('Enter')
    page.locator('#ext-gen112').click()
    page.get_by_role('link', name='Select Page').click()
    page.get_by_role('button', name='Create').click()

    link = page.get_by_role('link', name='Generated Report Link')
    link.wait_for(state='visible', timeout=REPORT_TIMEOUT_MS)
    return grab_pdf(page, lambda: link.click())
