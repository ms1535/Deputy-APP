"""
The ViaPath-specific part: what the login page looks like, and the clicks that export the
Visitation Activity Report. Everything else is in get_visits.py.

export_report() is filled in from the recording made with 2-record.bat. Until then it stops
with a message saying so, and nothing is saved.
"""


class NotSetUp(Exception):
    pass


def is_login_page(page):
    """True when ViaPath is showing its sign-in form rather than the report."""
    try:
        return page.locator('input[type="password"]').first.is_visible(timeout=2000)
    except Exception:
        return False


def log_in(page, username, password):
    """Fills the sign-in form. Generic: the first username/email box and the password box.
    Replace with the recorded login steps if ViaPath's form doesn't fit this."""
    user_box = page.locator(
        'input[type="email"], input[type="text"], input:not([type])').first
    user_box.fill(username)
    pw_box = page.locator('input[type="password"]').first
    pw_box.fill(password)
    pw_box.press('Enter')
    page.wait_for_load_state('networkidle', timeout=30000)


def export_report(page, day, grab_pdf):
    """Starts on the report page (report_url in settings.ini). Sets the date to `day` and
    returns the PDF's bytes. Shape, once recorded:

        date_text = day.strftime('%m/%d/%Y')
        page.get_by_label('Start Date').fill(date_text)
        page.get_by_label('End Date').fill(date_text)
        page.get_by_role('button', name='Run Report').click()
        return grab_pdf(page, lambda: page.get_by_role('button', name='PDF').click())

    grab_pdf wraps the one click that produces the PDF, and catches it whether ViaPath
    downloads it, opens it in a new tab, or shows it in the same tab.
    """
    raise NotSetUp('The ViaPath report steps have not been recorded yet. Run 2-record.bat, '
                   'record the report export, and send the recording so viapath_steps.py '
                   'can be finished.')
