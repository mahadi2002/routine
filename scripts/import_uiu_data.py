"""Imports UIU programmes, curricula and academic calendars from the owner's spreadsheets.

Usage (needs openpyxl):
  python scripts/import_uiu_data.py <UIU_All_Programs_Curricula.xlsx> <UIU_Academic_Calendars.xlsx> [--term "Fall 2026" --code 263]

Writes:
  data/uiu/catalog.json             schools, programmes and each programme's curriculum batches (no courses)
  data/uiu/courses/<programme>.json  that programme's courses per curriculum batch (loaded only when needed)
  data/calendars/uiu-<code>-<series>.json  the graduate and pharmacy calendars of the term
  stdout: the undergraduate calendar's rules, to compare with the hand-checked data/calendars/uiu-<code>.json

Data fixes applied (reported on stderr): U+FFFD (lost dashes) cleaned; dates printed a year late (e.g.
Christmas "Dec 25, 2027" in a Fall 2026 calendar) moved back a year.
"""
import argparse, json, re, sys
from datetime import date, timedelta
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent
SCHOOLS = [
    ('sobe', 'School of Business & Economics'),
    ('sose', 'School of Science & Engineering'),
    ('sohss', 'School of Humanities & Social Sciences'),
    ('sols', 'School of Life Sciences'),
]
# Spreadsheet programme name -> (id, school, display name, short degree, level, calendar series)
PROGRAMMES = {
    'BBA': ('bba', 'sobe', 'Business Administration', 'BBA', 'undergraduate', 'undergraduate'),
    'BBA in AIS': ('bba-ais', 'sobe', 'Accounting & Information Systems', 'BBA in AIS', 'undergraduate', 'undergraduate'),
    'BS Economics': ('eco', 'sobe', 'Economics', 'BSECO', 'undergraduate', 'undergraduate'),
    'MBA': ('mba', 'sobe', 'Business Administration', 'MBA', 'graduate', 'graduate'),
    'EMBA': ('emba', 'sobe', 'Business Administration (Executive)', 'EMBA', 'graduate', 'graduate'),
    'MS Economics': ('mseco', 'sobe', 'Economics', 'MSECO', 'graduate', 'graduate'),
    'MIHRM': ('mihrm', 'sobe', 'International Human Resource Management', 'MIHRM', 'graduate', 'graduate'),
    'BSc CSE': ('cse', 'sose', 'Computer Science and Engineering', 'BSCSE', 'undergraduate', 'undergraduate'),
    'BSc Data Science': ('ds', 'sose', 'Data Science', 'BSDS', 'undergraduate', 'undergraduate'),
    'BSc EEE': ('eee', 'sose', 'Electrical & Electronic Engineering', 'BSEEE', 'undergraduate', 'undergraduate'),
    'BSc CE': ('ce', 'sose', 'Civil Engineering', 'BSCE', 'undergraduate', 'undergraduate'),
    'MSc CSE': ('mscse', 'sose', 'Computer Science and Engineering', 'MSCSE', 'graduate', 'graduate'),
    'BA English': ('english', 'sohss', 'English', 'BA in English', 'undergraduate', 'undergraduate'),
    'BSS EDS': ('eds', 'sohss', 'Environment and Development Studies', 'BSSEDS', 'undergraduate', 'undergraduate'),
    'BSS MSJ': ('msj', 'sohss', 'Media Studies and Journalism', 'BSSMSJ', 'undergraduate', 'undergraduate'),
    'MDS': ('mds', 'sohss', 'Development Studies', 'MDS', 'graduate', 'graduate'),
    'B.Pharm': ('pharmacy', 'sols', 'Pharmacy', 'BPharm', 'undergraduate', 'pharmacy'),
    'BSc BGE': ('bge', 'sols', 'Biotechnology and Genetic Engineering', 'BSBGE', 'undergraduate', 'undergraduate'),
}
SERIES_OF_CAL = {'Undergraduate (trimester)': 'undergraduate', 'Graduate': 'graduate', 'Pharmacy (B.Pharm)': 'pharmacy'}
WEEKDAYS = {'saturday': 'SAT', 'sunday': 'SUN', 'monday': 'MON', 'tuesday': 'TUE', 'wednesday': 'WED', 'thursday': 'THU', 'friday': 'FRI'}

fixes = []


def clean(v):
    if v is None:
        return None
    s = str(v).replace('�', '–').strip()
    s = re.sub(r'\s+', ' ', s)
    return None if s in ('', '–', '-', '—') else s


def batch_name(v):
    """"Curriculum: Batch 231 onward (Spring 2023)" -> "Batch 231 onward (Spring 2023)"."""
    return re.sub(r'^(?:Curriculum|Course flow chart):\s*', '', clean(v) or 'Current')


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40]


def course_kind(title):
    return 'lab' if re.search(r'laborator|\blab\b|sessional|practical', title, re.I) else 'theory'


def import_curricula(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    per = {}
    for r in list(wb['All Courses'].iter_rows(values_only=True))[1:]:
        prog, batch, category, group, req, code, title, credits, prereq = (list(r) + [None] * 9)[:9]
        if prog not in PROGRAMMES or not code or not title:
            continue
        title = clean(title)
        cur = per.setdefault(prog, {}).setdefault(batch_name(batch), {})
        # "MSJ 2001/MSJ 2002" lists two codes for one course; elective slots ("GED OPT1", "CE 42XX") aren't courses.
        codes = [re.sub(r'\s+', ' ', p.strip().upper()) for p in str(code).split('/')]
        codes = [c for c in codes if re.fullmatch(r'[A-Z]{2,5} \d{3,4}[A-Z]?', c) and c not in cur]
        if not codes:
            continue
        code = codes[0]
        try:
            cr = float(credits)
            cr = int(cr) if cr == int(cr) else cr
        except (TypeError, ValueError):
            cr = None
        c = {'code': code, 'title': title, 'kind': course_kind(title)}
        if cr is not None:
            c['credits'] = cr
        cat = clean(category)
        if cat:
            c['category'] = cat
        pre = clean(prereq)
        if pre and pre.lower() not in ('none', 'n/a'):
            c['prerequisites'] = pre
        for k in codes:
            cur[k] = {**c, 'code': k}
    return per


def term_number(v):
    """3 or "Trimester 3 (12 credit hr)" -> 3; "Year 2, 1st Semester" -> 3 (two semesters a year)."""
    if isinstance(v, (int, float)):
        return int(v)
    v = str(v or '')
    m = re.match(r'\s*(?:Trimester|Semester|Term)\s+(\d+)', v, re.I)
    if m:
        return int(m.group(1))
    m = re.match(r'\s*(\d+)(?:st|nd|rd|th)\s+(?:Trimester|Semester)', v, re.I)
    if m:
        return int(m.group(1))
    n = r'(\d+|first|second|third|fourth|fifth)(?:st|nd|rd|th)?'
    m = re.match(rf'\s*(?:Year\s+{n}|{n}\s+Year),?\s*{n}\s+Semester', v, re.I)
    if not m:
        return None
    words = {'first': 1, 'second': 2, 'third': 3, 'fourth': 4, 'fifth': 5}
    num = lambda x: int(x) if x.isdigit() else words[x.lower()]
    year = num(m.group(1) or m.group(2))
    return (year - 1) * 2 + num(m.group(3))


def plan_for(plans, batch):
    """The plan printed for a curriculum batch; the two sheets name some batches differently
    ("Course flow chart: Batch 231 onward" vs "Curriculum: Batch 231 onward (Spring 2023)")."""
    if batch in plans:
        return plans[batch]
    m = re.search(r'Batch (\d{3})', batch)
    for k, v in plans.items():
        if m and re.search(rf'Batch {m.group(1)}', k):
            return v
    return None


def import_plans(path):
    """Suggested courses per term number, from the curriculum's printed trimester or semester plan."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    plans = {}
    for r in list(wb['Trimester Plans'].iter_rows(values_only=True))[1:]:
        prog, batch, term, _sl, code, title = (list(r) + [None] * 6)[:6]
        term = term_number(term)
        if prog not in PROGRAMMES or not title or not term:
            continue
        entry = {'title': clean(title)}
        code = re.sub(r'\s+', ' ', str(code or '').strip().upper())
        if re.fullmatch(r'[A-Z]{2,5} \d{3,4}[A-Z]?', code):
            entry['code'] = code
        terms = plans.setdefault(prog, {}).setdefault(batch_name(batch), {})
        terms.setdefault(int(term), []).append(entry)
    return plans


# Batches whose degree requirements are published but whose course lists aren't in the spreadsheet, and the published
# totals of bundled batches. Each figure is from the department's curriculum PDF (checked 1 Nov 2026). The older
# BSCSE batches' course lists and plans come from those PDFs: run scripts/import-cse-curricula.mjs after this script.
BATCH_RULES = {
    "bba": [
        {"id": "spring-2023-onwards", "degreeCredits": 125, "source": "https://sobe.uiu.ac.bd/bba/program-requirements/batch-spring-2023-to-onwards/"},
        {"id": "spring-2021-fall-2022", "degreeCredits": 124, "source": "https://sobe.uiu.ac.bd/bba/program-requirements/batch-spring-2021-to-fall-2022/"},
        {"id": "fall-2018-fall-2020", "degreeCredits": 120, "source": "https://sobe.uiu.ac.bd/bba/program-requirements/batch-fall-2018-to-fall-2020/"}
    ],
    "cse": [
        {
            "id": "summer-2026-onwards",
            "degreeCredits": 141,
            "minCgpa": 2.0,
            "source": "https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2026/04/BSCSE_Curriculum__UIU_2026.pdf"
        },
        {
            "id": "spring-2023-to-spring-2026",
            "name": "Spring 2023 to Spring 2026",
            "degreeCredits": 138,
            "minCgpa": 2.0,
            "source": "https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2025/08/BSCSE-Curriculum-UIU-1.pdf"
        },
        {
            "id": "spring-2021-to-fall-2022",
            "name": "Spring 2021 to Fall 2022",
            "degreeCredits": 137,
            "minCgpa": 2.0,
            "source": "https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2026/09/BSCSE_Curriculum-211.pdf"
        },
        {
            "id": "fall-2018-to-fall-2020",
            "name": "Fall 2018 to Fall 2020",
            "degreeCredits": 137,
            "minCgpa": 2.0,
            "source": "https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2025/08/BSCSE-20.9.18-from-183.pdf"
        },
        {
            "id": "spring-2016-to-summer-2018",
            "name": "Spring 2016 to Summer 2018",
            "degreeCredits": 138,
            "minCgpa": 2.0,
            "source": "http://cse.webarchive.uiu.ac.bd/ug-program/course-plan-old/"
        }
    ]
}


# Programme totals the spreadsheet doesn't state, from the school's own pages (checked 3 Nov 2026).
PROGRAMME_RULES = {
    # "Completion of 125 credit hours": https://sobe.uiu.ac.bd/?p=1276 (BBA in AIS, Spring 2023 onward)
    # "Total credits : 125" (Spring 2023 onward): https://sobe.uiu.ac.bd/?p=1259; the spreadsheet says 123.
    "bba": {"degreeCredits": 125},
    "bba-ais": {"degreeCredits": 125},
    # "An 18 months long 39 credit hours MDS program": https://sohss.uiu.ac.bd/?p=1376
    "mds": {"degreeCredits": 39},
}


# The spreadsheet's BSECO Fall 2018-Fall 2020 course list has no credits. Each course takes its credits from the same
# code in the other curricula; these three appear nowhere else. Every category then adds up to the totals its heading
# states (required GED 27, core 19 courses 57, optional and open electives 3 each).
CREDIT_FILL = {
    ('eco', 'Fall 2018-Fall 2020'): {'ECO 2304': 3, 'ECO 2305': 3, 'ECO 3341': 3},
    # Blank on https://sobe.uiu.ac.bd/economics/course-summary/; the core's 60 credits make it 3.
    ('eco', 'Course Summary (web)'): {'ECO 1374': 3, 'BST 2216': 3},
}

# Trimester plans the spreadsheet lacks, by course code (the curriculum's own code where the page pairs an old and new one).
# BSECO Fall 2026 onwards: https://sobe.uiu.ac.bd/economics/course-plan/ (122 credits, the degree's total).
PLAN_FILL = {
    ('eco', 'Fall 2026 onwards'): [
        ['ECO 1304', 'ECO 1301', 'ENG 1011'],
        ['ECO 1335', 'ENG 1013', 'ECO 1302'],
        ['ECO 2307', 'CST 1206', 'BDS 1201', 'BUS 1102'],
        ['ECO 1376', 'ECO 2316', 'ECO 2319'],
        ['ECO 3305', 'ECO 3306', 'BUS 2112'],
        ['ECO 3362', 'ECO 3310', 'ECO 2365'],
        ['ECO 3350', 'ECO 3373', 'ACN 1205', 'Open Elective 1'],
        ['ECO 3325', 'ECO 3374', 'Open Elective 2', 'Open Elective 3'],
        ['ECO 3361', 'ECO 2320', 'Open Elective 4', 'Optional GED 1'],
        ['ECO 3313', 'ECO 4350', 'Optional GED 2', 'Open Elective 5'],
        ['ECO 4390', 'Open Elective 6', 'Open Elective 7', 'Open Elective 8'],
        ['ECO 4396', 'Open Elective 9'],
    ],
}


def degree_rules(path):
    """Credits needed for the degree (and the minimum CGPA, when stated) from the Programs sheet's rule text."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for r in list(wb['Programs'].iter_rows(values_only=True))[1:]:
        prog, rule = r[1], str(r[7] or '')
        m = (re.search(r'Degree:\s*([\d.]+)\s*credit', rule) or re.search(r'Minimum\s+([\d.]+)\s*credit', rule, re.I)
             or re.search(r'([\d.]+)\s*credits\b', rule) or re.search(r'=\s*([\d.]+)\b', rule))
        cg = re.search(r'minimum CGPA\s*([\d.]+)|min GPA\s*([\d.]+)', rule, re.I)
        info = {}
        if m:
            v = float(m.group(1).rstrip('.'))
            info['degreeCredits'] = int(v) if v == int(v) else v
        # UIU's grading policy sets CGPA 2.00 for every degree; a programme's own rule can only state the same or more.
        info['minCgpa'] = float((cg.group(1) or cg.group(2)).rstrip('.')) if cg else 2.0
        out[prog] = info
    return out


def write_catalog(per, plans, rules):
    out_dir = ROOT / 'data' / 'uiu' / 'courses'
    out_dir.mkdir(parents=True, exist_ok=True)
    schools = []
    for sid, sname in SCHOOLS:
        depts = []
        for prog, (pid, school, name, short, level, series) in PROGRAMMES.items():
            if school != sid:
                continue
            curricula = per.get(prog, {})
            entries = [{'id': slug(b) or 'current', 'name': b} for b in curricula]
            for rule in BATCH_RULES.get(pid, []):
                known = next((e for e in entries if e['id'] == rule['id']), None)
                if known:
                    known.update({k: v for k, v in rule.items() if k != 'name'})
                else:
                    entries.append(dict(rule))
                    # Published requirements only: an empty course list keeps the course file in step with the catalog.
                    curricula.setdefault(rule['name'], {})
            depts.append({'id': pid, 'name': name, 'program': short, 'level': level, 'calendar': series, **rules.get(prog, {}), **PROGRAMME_RULES.get(pid, {}), 'curricula': entries})
            data = {'programme': pid, 'curricula': []}
            for b, cs in curricula.items():
                cu = {'id': slug(b) or 'current', 'name': b, 'courses': list(cs.values())}
                if (pid, b) in CREDIT_FILL:
                    known = {c['code']: c['credits'] for p in per.values() for bb in p.values() for c in bb.values() if c.get('credits')}
                    known.update(CREDIT_FILL[(pid, b)])
                    for c in cu['courses']:
                        c.setdefault('credits', known.get(c['code']))
                plan = plan_for(plans.get(prog, {}), b)
                if plan:
                    cu['plan'] = [{'term': t, 'courses': plan[t]} for t in sorted(plan)]
                elif (pid, b) in PLAN_FILL:
                    by_code = {c['code']: c for c in cu['courses']}
                    cu['plan'] = [{'term': i + 1, 'courses': [{'title': by_code[k]['title'], 'code': k} if k in by_code else {'title': k} for k in t]}
                                  for i, t in enumerate(PLAN_FILL[(pid, b)])]
                data['curricula'].append(cu)
            (out_dir / f'{pid}.json').write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        schools.append({'id': sid, 'name': sname, 'departments': depts})
    catalog = {
        'institution': 'uiu',
        'source': "UIU programmes and curricula from the department and school websites (scraped 30 Oct 2026, owner's spreadsheet). "
                  'Course lists per programme are in data/uiu/courses/. Regenerate with scripts/import_uiu_data.py.',
        'schools': schools,
    }
    (ROOT / 'data' / 'uiu' / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    n = sum(len(c) for p in per.values() for c in p.values())
    print(f'catalog: {len(PROGRAMMES)} programmes, {sum(len(p) for p in per.values())} curricula, {n} courses', file=sys.stderr)


def d(v):
    return v.date() if hasattr(v, 'date') else v


def build_calendar(rows, footnote, series, code, term):
    rows = [dict(zip(['cal', 'term', 'progs', 'pdate', 'pday', 'event', 'start', 'end', 'type', 'check'], r)) for r in rows]
    begin = next(d(r['start']) for r in rows if r['type'] == 'Classes begin')
    # A date more than 4 months after the term's start was printed a year late (Christmas 2027).
    for r in rows:
        s, e = d(r['start']), d(r['end']) or d(r['start'])
        if s and s > begin + timedelta(days=200):
            fixes.append(f"{r['cal']}: {r['event']} {s} -> {s.replace(year=s.year - 1)} (printed a year late)")
            s, e = s.replace(year=s.year - 1), e.replace(year=e.year - 1)
        r['s'], r['e'] = s, e
    finals = [r for r in rows if r['type'] == 'Exam' and re.search(r'final', r['event'], re.I)]
    prep = [r for r in rows if re.search(r'suspend', r['event'], re.I) and re.search(r'exam|prep', r['event'], re.I)]
    last_class = min([r['s'] for r in finals + prep if r['s'] > begin]) - timedelta(days=1)
    rules, events = [], []
    for r in rows:
        t, ev, s, e = r['type'], clean(r['event']), r['s'], r['e']
        title = re.sub(r'\*+', '', ev).strip()
        one = {'start': s.isoformat()} if s == e else {'start': s.isoformat(), 'end': e.isoformat()}
        if t == 'Holiday':
            rule = {'id': f'h-{s.isoformat()}', 'type': 'HOLIDAY', 'title': re.sub(r'^Holiday:\s*', '', title), **one}
            if '*' in ev or re.search(r'moon|shab|eid', title, re.I):
                rule['tentative'] = True
                rule['note'] = 'Subject to the appearance of the moon'
            rules.append(rule)
        elif t == 'Exam' and re.search(r'suspend', ev, re.I):
            rules.append({'id': f'susp-{s.isoformat()}', 'type': 'SUSPENSION', 'title': 'Classes suspended for exam preparation', **one})
        elif t == 'Exam':
            kind = 'FINAL' if re.search(r'final', ev, re.I) else 'MID'
            rules.append({'id': kind.lower(), 'type': 'EXAM_WINDOW', 'exam': kind, 'title': 'Final exams' if kind == 'FINAL' else 'Mid-term exams', **one})
        elif t == 'Classes suspended':
            rules.append({'id': f'susp-{s.isoformat()}', 'type': 'SUSPENSION', 'title': 'Classes suspended', **one})
        elif t == 'Make-up / regular class':
            m = re.search(r'(saturday|sunday|monday|tuesday|wednesday|thursday|friday)', ev, re.I)
            if m:
                rules.append({'id': f'm-{s.isoformat()}', 'type': 'MAKEUP_DAY', 'date': s.isoformat(), 'weekday': WEEKDAYS[m.group(1).lower()], 'title': title})
        elif t in ('Classes begin', 'Orientation', 'Registration') or s < begin:
            if t == 'Classes begin':
                events.append({'id': 'e-begin', 'kind': 'ACADEMIC', 'title': 'Classes begin', 'start': s.isoformat()})
        else:
            kind = 'PAYMENT' if re.search(r'installment', ev, re.I) else 'ACADEMIC'
            item = {'id': f"e-{s.isoformat()}-{slug(title)[:20]}", 'kind': kind, 'title': title, **one}
            events.append(item)
    trimester_id = f'uiu-{code}' if series == 'undergraduate' else f'uiu-{code}-{series}'
    return {
        'institution': {'id': 'uiu', 'name': 'United International University', 'shortName': 'UIU'},
        'trimester': {'id': trimester_id, 'institutionId': 'uiu', 'code': code, 'name': term + (' (graduate)' if series == 'graduate' else ' (B.Pharm semester)' if series == 'pharmacy' else '')},
        'version': {
            'id': f'{trimester_id}-v1',
            'trimesterId': trimester_id,
            'version': 1,
            'publishedAt': date.today().isoformat(),
            'source': f"{rows[0]['cal']} (imported from the official calendar spreadsheet). Notes: {clean(footnote) or ''}",
            'classesStart': begin.isoformat(),
            'classesEnd': last_class.isoformat(),
            'rules': rules,
            'events': events,
        },
    }


def import_calendars(path, term, code):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    rows = list(wb['Academic Calendars'].iter_rows(values_only=True))[1:]
    notes = {r[0]: r[1] for r in list(wb['Footnotes & Next Term'].iter_rows(values_only=True))[1:]}
    out = {}
    for name in dict.fromkeys(r[0] for r in rows):
        sel = [r for r in rows if r[0] == name]
        if sel[0][1] != term:
            continue
        series = SERIES_OF_CAL[sel[0][2]]
        out[series] = build_calendar(sel, notes.get(name), series, code, term)
    for series, cal in out.items():
        if series == 'undergraduate':
            print(json.dumps(cal['version']['rules'], ensure_ascii=False))
            continue
        p = ROOT / 'data' / 'calendars' / f"{cal['trimester']['id']}.json"
        p.write_text(json.dumps(cal, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        v = cal['version']
        print(f"{p.name}: classes {v['classesStart']}..{v['classesEnd']}, {len(v['rules'])} rules, {len(v['events'])} events", file=sys.stderr)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('curricula')
    ap.add_argument('calendars')
    ap.add_argument('--term', default='Fall 2026')
    ap.add_argument('--code', default='263')
    a = ap.parse_args()
    write_catalog(import_curricula(a.curricula), import_plans(a.curricula), degree_rules(a.curricula))
    import_calendars(a.calendars, a.term, a.code)
    for f in fixes:
        print('fixed:', f, file=sys.stderr)
