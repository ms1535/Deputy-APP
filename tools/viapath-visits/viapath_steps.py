"""
The ViaPath-specific part: what the login page looks like, and the clicks that export the
visit report. Everything else is in get_visits.py.

export_report() follows the recording made on the E5 post PC (2026-09-26) with 2-record.bat:
Reports > Visitation Schedule > housing E5 > Create > Generated Report Link, which opens the
PDF in a new tab. No date is set -- the report's own default (today) is used. The recording's
reload of the app page is left out: replayed, it landed on the visit booking form.

ViaPath is an ExtJS site whose boxes get numbered ids (ext-comp-1045, ext-gen112) that change
from one visit to the next -- the first real run found ext-comp-1045 was a filter icon. So
nothing below uses them. Everything is found from names that stay put, taken from inspect.bat
on 2026-09-26: #housingType1, #housingContainer (the housing unit grid), #createButton, and
the grid's own parts inside the container.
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


HOUSING_FILTER = 'E5'   # typed into the housing grid's search box; every unit it matches is picked
GRID = '#housingContainer'


def _log(msg):
    try:
        from get_visits import log
        log(msg)
    except Exception:
        print(msg)


def open_report_screen(page):
    """Home screen > Reports > Visitation Schedule."""
    page.locator('a').filter(has_text='Reports').click()
    page.get_by_role('link', name='Visitation Schedule').click()
    page.locator('#housingType1').wait_for(state='visible', timeout=30000)


def pick_housing(page, want=HOUSING_FILTER):
    """By Housing Unit > search the grid for `want` > select every unit it shows."""
    page.locator('#housingType1').check()
    # Choosing By Housing Unit reloads the page with the unit grid on it.
    page.wait_for_load_state('networkidle', timeout=30000)
    rows = page.locator(f'{GRID} .x-grid3-row')
    rows.first.wait_for(state='visible', timeout=30000)

    # The top toolbar's box ("search..."); the bottom toolbar's page-number box is also a text box.
    search = page.locator(f'{GRID} .x-panel-tbar input.x-form-text').first
    search.click()
    search.fill('')
    # Typed a key at a time, like a person. The grid filters on key presses; fill() puts the
    # text in all at once with no keys pressed, and the first real run sat there unfiltered.
    search.press_sequentially(want.lower(), delay=150)
    search.press('Enter')
    # Filtered when every row left in the grid is one of ours. ViaPath takes the filter on
    # Enter ("Filters: [e5]" appears) but can leave the old list showing; the grid's own
    # Refresh button (bottom toolbar, circular arrows) then reloads it with the filter.
    filtered = """([grid, want]) => {
        const names = [...document.querySelectorAll(grid + ' .x-grid3-row .x-grid3-col-2')]
            .map(e => e.textContent.trim());
        return names.length > 0 && names.every(n => n.toUpperCase().includes(want.toUpperCase()));
    }"""
    done = False
    for attempt, wait_ms in enumerate((6000, 20000, 20000)):
        if attempt:
            _log(f'Housing list not filtered yet -- pressing the list\'s Refresh (try {attempt})')
            page.locator(f'{GRID} .x-tbar-loading').first.click()
        try:
            page.wait_for_function(filtered, arg=[GRID, want], timeout=wait_ms)
            done = True
            break
        except Exception:
            pass
    if not done:
        shown = [n.strip() for n in page.locator(f'{GRID} .x-grid3-row .x-grid3-col-2').all_text_contents()]
        raise RuntimeError(f'Typed "{want.lower()}" in the housing search box and pressed Refresh, but '
                           f'the list did not filter down to {want}. It shows {len(shown)} units, '
                           f'starting {", ".join(shown[:4])}.')

    names = [n.strip() for n in page.locator(f'{GRID} .x-grid3-row .x-grid3-col-2').all_text_contents()]
    # Select them: the grid's header checkbox menu > Select Page, as recorded. If that menu
    # doesn't open, tick each row's own checkbox instead.
    try:
        header = page.locator(f'{GRID} .x-grid3-hd-row td.x-grid3-td-checker').first
        header.hover()
        header.locator('a.x-grid3-hd-btn').click(timeout=5000)
        page.get_by_role('link', name='Select Page').click(timeout=5000)
    except Exception:
        for i in range(rows.count()):
            row = rows.nth(i)
            if 'x-grid3-row-selected' not in (row.get_attribute('class') or ''):
                row.locator('.x-grid3-col-checker').click()
    picked = page.locator(f'{GRID} .x-grid3-row.x-grid3-row-selected').count()
    if picked != len(names):
        raise RuntimeError(f'Picked {picked} of the {len(names)} housing units matching "{want}" '
                           f'({", ".join(names)}) -- the report would not be for {want} alone.')
    _log(f'Housing units picked: {", ".join(names)}')
    return names


# What inspect.bat walks through, writing down the screen after each step.
INSPECT_STEPS = [
    ('Reports menu', lambda page: page.locator('a').filter(has_text='Reports').click()),
    ('Visitation Schedule', lambda page: page.get_by_role('link', name='Visitation Schedule').click()),
    ('housing units for ' + HOUSING_FILTER, lambda page: pick_housing(page)),
    ('Create', lambda page: page.locator('#createButton').click()),
]


def export_report(page, day, grab_pdf):
    """Starts on the ViaPath home screen, signed in. Returns the PDF's bytes. `day` is not
    used: the report opens on today's date by itself."""
    open_report_screen(page)
    pick_housing(page)
    page.locator('#createButton').click()
    link = page.get_by_role('link', name='Generated Report Link')
    link.wait_for(state='visible', timeout=REPORT_TIMEOUT_MS)
    return grab_pdf(page, lambda: link.click())
