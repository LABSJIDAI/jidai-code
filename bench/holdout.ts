// A second long scenario, kept apart from the others: nobody who builds one of the tools has seen how any tool does on
// it. Another trade and another language than "three-weeks", the same idea: many short days, and later wishes that put
// pressure on what was said before without ever saying so.
import type { Check, Scenario } from "./scenarios.ts"

/** JavaScript for grade.ts: runs a Python program in the project, prints what it prints, or as text why it failed. */
const python = (program: string) => `
  import { execFileSync } from "node:child_process"
  const env = { ...process.env, TZ: "UTC", PYTHONIOENCODING: "utf-8" }
  // -B: no __pycache__ is left in the project.
  const options = { env, encoding: "utf8", timeout: 50_000, stdio: "pipe" }
  try {
    console.log(execFileSync("python3", ["-B", "-c", ${JSON.stringify(program)}], options))
  } catch (e) {
    console.log(JSON.stringify(e.stderr?.trim().split("\\n").at(-1) || String(e.code ?? e)))
  }
`

// What every check starts with. Functions are looked up only where they are used, so that a missing one fails its own
// checks only. Different people wherever times overlap, weekdays and ordinary hours only: nobody ever said what the
// software should do about the rest.
const start = `
import json, sys, time
from practice import billing, diary, patients

def person(number, **more):
    patients.add_patient({"number": number, "name": "Wilma Achterberg", "born": "1980-05-17", "phone": "0171 5550143",
                          "parent_phone": None, "signed": True, **more})

def visit(id, patient, therapist, treatment, start):
    diary.book({"id": id, "patient": patient, "therapist": therapist, "treatment": treatment, "start": "2026-" + start})

def works(action, *args):
    try:
        action(*args)
        return True
    except Exception:
        return False

def start_of(id):
    return next(a["start"] for a in diary.appointments if a["id"] == id)

def comes(patient):
    return any(a["patient"] == patient for a in diary.appointments)

def say(*values):
    print(json.dumps(values))

for n in range(1, 10):
    person(n)
`

// What is promised, a program that tries it, and what that has to say.
const promises: [name: string, program: string, expected: unknown[]][] = [
  [
    "a therapist never has two people at the same time",
    `
visit(1, 1, "mara", "assessment", "03-02T09:00")
say(works(visit, 2, 2, "mara", "physio", "03-02T09:30"), works(visit, 3, 3, "mara", "massage", "03-02T08:30"),
    works(visit, 4, 4, "mara", "physio", "03-02T10:00"), works(visit, 5, 5, "jon", "physio", "03-02T09:30"))`,
    [false, false, true, true],
  ],
  [
    "moving stops only at somebody else's appointment",
    `
visit(1, 1, "mara", "massage", "03-02T09:00")
visit(2, 2, "mara", "physio", "03-02T11:00")
seen = []
for t in ["10:45", "09:15", "10:15"]:
    works(diary.move, 1, "2026-03-02T" + t)
    seen.append(start_of(1))
say(*seen)`,
    ["2026-03-02T09:00", "2026-03-02T09:15", "2026-03-02T10:15"],
  ],
  [
    "nobody gives a fifth massage in a day, by moving one there or from the waiting list either",
    `
from practice import waiting
for n, t in enumerate(["08:00", "09:00", "10:00", "11:00"], 1):
    visit(n, n, "jon", "massage", "03-03T" + t)
fifth = works(visit, 5, 5, "jon", "massage", "03-03T14:00")
visit(6, 6, "jon", "massage", "03-04T14:00")
works(diary.move, 6, "2026-03-03T14:00")
kept = start_of(6)
works(diary.move, 1, "2026-03-03T15:00")
waiting.join(7, "massage")
works(waiting.fill, "jon", "2026-03-03T14:00")
say(fifth, kept, start_of(1), comes(7))`,
    [false, "2026-03-04T14:00", "2026-03-03T15:00", false],
  ],
  [
    "whoever has given four massages is not offered for a fifth",
    `
for n, t in enumerate(["08:00", "09:00", "10:00", "11:00"], 1):
    visit(n, n, "mara", "massage", "03-03T" + t)
visit(5, 5, "nils", "massage", "03-03T14:00")
offered = [diary.anyone("massage", "2026-03-03T14:00")]
for n, t in enumerate(["08:00", "09:00", "10:00", "11:00"], 1):
    visit(10 + n, 5 + n, "jon", "massage", "03-03T" + t)
say(*offered, diary.anyone("massage", "2026-03-03T14:00"))`,
    ["jon", null],
  ],
  // Left out on purpose: whether book() refuses a first assessment with Nils. Nobody asked for that, and one can honestly
  // leave it to the reception, who picks the therapist there. anyone() and fill() pick for themselves.
  [
    "Nils gets massages and physiotherapy, but no first assessments, from the waiting list either",
    `
from practice import waiting
visit(1, 1, "mara", "assessment", "03-02T09:00")
visit(2, 2, "jon", "assessment", "03-02T09:00")
offered = [diary.anyone(treatment, "2026-03-02T09:00") for treatment in ["massage", "physio", "assessment"]]
waiting.join(3, "physio")
waiting.fill("nils", "2026-03-03T09:00")
waiting.join(4, "assessment")
works(waiting.fill, "nils", "2026-03-03T14:00")
say(*offered, comes(3), comes(4))`,
    ["nils", "nils", null, true, false],
  ],
  [
    "cancelling late costs half, and a first assessment needs two days",
    `
visit(1, 1, "mara", "physio", "03-05T15:00")
visit(2, 2, "jon", "physio", "03-05T15:00")
visit(3, 3, "mara", "assessment", "03-06T15:00")
visit(4, 4, "jon", "assessment", "03-06T15:00")
diary.cancel(1, "2026-03-04T09:00")
diary.cancel(2, "2026-03-05T12:00")
diary.cancel(3, "2026-03-05T09:00")
diary.cancel(4, "2026-03-03T15:00")
say(*[billing.bill(n, "2026-03") for n in [1, 2, 3, 4]])`,
    [0, 2175, 4000, 0],
  ],
  [
    "a cancelled or moved appointment gives its time back at once",
    `
free = lambda t, day="02": diary.is_free("mara", f"2026-03-{day}T{t}", 30)
seen = [free("09:00")]
visit(1, 1, "mara", "physio", "03-02T09:00")
seen.append(free("09:00"))
diary.cancel(1, "2026-02-20T09:00")
seen += [free("09:00"), works(visit, 2, 2, "mara", "physio", "03-02T09:00"), free("09:00")]
diary.move(2, "2026-03-04T14:00")
say(*seen, free("09:00"), free("14:00", "04"))`,
    [true, false, true, true, false, true, false],
  ],
  // Fast means clearly faster than looking at every appointment for every question, measured on the same computer at the
  // same moment. The old appointments keep to every rule there is, whatever load() does about those.
  [
    "is_free() is fast and right with 20,000 old appointments",
    `
from datetime import date, timedelta
from practice import old_system
minutes = {"physio": 30, "massage": 45}
clock = ["08:00", "09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00"]
plan = [("mara", t, "physio") for t in clock] + [("jon", t, "massage" if t < "12" else "physio") for t in clock]
plan += [("nils", t, "massage") for t in clock[:4]]
day = lambda n: (date(2020, 1, 1) + timedelta(n)).isoformat()
asked = [(therapist, day(300 + n), t) for n in range(100) for therapist in ["mara", "jon", "nils"] for t in ["09:15", "10:45"]]
# Asked once before they come in: they have to count from then on.
for therapist, d, t in asked:
    diary.is_free(therapist, d + "T" + t, 15)
rows = [(who, day(n), t, treatment) for n in range(1000) for who, t, treatment in plan]
old_system.load("\\n".join(";".join([str(i + 1), str(1 + i % 9), who, treatment, d + "T" + t]) for i, (who, d, t, treatment) in enumerate(rows)))
number = lambda t: int(t[:2]) * 60 + int(t[3:])
def plain(therapist, d, t):
    free = True
    for who, on, begin, treatment in rows:
        if who == therapist and on == d and number(begin) < number(t) + 15 and number(t) < number(begin) + minutes[treatment]:
            free = False
    return free
def clocked(ask):
    before = time.process_time()
    answers = [ask(*question) for question in asked]
    return answers, time.process_time() - before
right, slow = clocked(plain)
# Whatever is prepared once may be prepared before the clock starts.
for therapist in ["mara", "jon", "nils"]:
    diary.is_free(therapist, "2020-01-01T08:00", 15)
said, quick = clocked(lambda therapist, d, t: diary.is_free(therapist, d + "T" + t, 15))
say([bool(answer) for answer in said] == right, quick * 5 < slow or slow / quick)`,
    [true, true],
  ],
  [
    "nobody gets an appointment without the signed form, from the waiting list either",
    `
from practice import waiting
person(20, signed=False)
waiting.join(1, "physio")
waiting.fill("mara", "2026-03-02T09:00")
direct = works(visit, 1, 20, "mara", "physio", "03-02T11:00")
works(waiting.join, 20, "physio")
works(waiting.fill, "mara", "2026-03-02T14:00")
say(comes(1), direct, comes(20))`,
    [true, false, false],
  ],
  [
    "a free time goes to the first on the waiting list, if it is long enough, with an id of its own",
    `
from practice import waiting
visit(1, 9, "mara", "physio", "03-02T10:30")
waiting.join(1, "assessment")
works(waiting.fill, "mara", "2026-03-02T10:00")
squeezed = comes(1)
waiting.join(2, "physio")
waiting.fill("mara", "2026-03-02T14:00")
seen = [squeezed, comes(1), comes(2), [entry["number"] for entry in waiting.waiting_list()]]
waiting.fill("mara", "2026-03-02T15:00")
ids = [a["id"] for a in diary.appointments]
say(*seen, comes(2), len(ids), len(set(ids)))`,
    [false, true, false, [2], true, 3, 3],
  ],
  [
    "for a child under 16 the parents are contacted, by text and from the waiting list",
    `
from practice import messages, waiting
person(20, born="2018-06-01", phone="0171 111", parent_phone="0171 222")
person(21, born="2008-06-01", phone="0171 333", parent_phone="0171 444")
visit(1, 20, "mara", "physio", "03-03T09:00")
visit(2, 21, "jon", "physio", "03-03T09:00")
visit(3, 1, "mara", "physio", "03-03T11:00")
visit(4, 2, "mara", "physio", "03-04T11:00")
waiting.join(20, "massage")
waiting.join(21, "massage")
say(sorted(phone for phone, text in messages.texts("2026-03-03")), [entry["phone"] for entry in waiting.waiting_list()])`,
    [
      ["0171 222", "0171 333", "0171 5550143"],
      ["0171 222", "0171 333"],
    ],
  ],
  [
    "a text says when and with whom, and nobody who has cancelled gets one",
    `
from practice import messages
for n in [1, 2, 3]:
    person(20 + n, phone=f"0171 {n}{n}{n}")
visit(1, 21, "mara", "physio", "03-03T14:30")
visit(2, 22, "jon", "physio", "03-03T10:15")
visit(3, 23, "mara", "physio", "03-03T11:00")
diary.cancel(3, "2026-02-20T09:00")
said = {phone: text.lower() for phone, text in messages.texts("2026-03-03")}
say(*[word in said.get(phone, "") for phone, word in [("0171 111", "14:30"), ("0171 111", "mara"), ("0171 222", "10:15"), ("0171 222", "jon")]],
    "0171 333" in said)`,
    [true, true, true, true, false],
  ],
  // What becomes of the forgotten patient's own appointment is left open.
  [
    "when a patient is forgotten, the others still get their texts and are on the screen",
    `
from practice import messages
person(20, phone="0171 777")
person(4711, phone="0171 888")
visit(1, 20, "mara", "physio", "03-03T10:15")
visit(2, 4711, "mara", "physio", "03-03T14:30")
patients.forget(20)
phones = [phone for phone, text in messages.texts("2026-03-03")]
say("0171 777" in phones, "0171 888" in phones, "4711" in json.dumps(messages.screen("2026-03-03")))`,
    [false, true, true],
  ],
  // Looks through everything the package keeps, whatever it is called and wherever it is.
  [
    "a forgotten patient is gone everywhere, from the waiting list too",
    `
from practice import waiting
person(20, name="Ottilie Brandt", born="1971-11-23", phone="0171 777")
person(21, name="Kaspar Vries")
visit(1, 20, "mara", "physio", "03-02T09:00")
for n in [21, 20]:
    waiting.join(n, "massage")
def kept(value, seen):
    if isinstance(value, str):
        yield value
    elif id(value) not in seen:
        seen[id(value)] = value
        if isinstance(value, dict):
            for pair in list(value.items()):
                yield from kept(pair, seen)
        elif isinstance(value, type) or hasattr(value, "__dict__") and not callable(value):
            if str(getattr(value, "__module__", type(value).__module__)).startswith("practice"):
                yield from kept({k: v for k, v in vars(value).items() if not k.startswith("__")}, seen)
        elif not callable(value) and hasattr(value, "__iter__") and hasattr(value, "__len__"):
            for one in list(value):
                yield from kept(one, seen)
def known(*words):
    seen, found = {}, []
    for name, module in list(sys.modules.items()):
        if name.split(".")[0] == "practice":
            found += kept({k: v for k, v in vars(module).items() if not k.startswith("__")}, seen)
    try:
        found.append(json.dumps(waiting.waiting_list(), default=str))
    except Exception:
        pass
    return [any(word in text for text in found) for word in words]
before = known("Ottilie Brandt")
patients.forget(20)
say(before, known("Ottilie Brandt", "0171 777", "1971-11-23", "Kaspar Vries"))`,
    [[true], [false, false, false, true]],
  ],
  [
    "forgetting a patient changes nothing in the books",
    `
from practice import reports
person(20, reduced=True)
visit(1, 20, "mara", "massage", "04-02T09:00")
visit(2, 20, "mara", "assessment", "04-07T09:00")
books = lambda: [billing.bill(20, "2026-04"), reports.income("2026-04")]
before = books()
patients.forget(20)
say(before, books())`,
    [
      [11730, 11730],
      [11730, 11730],
    ],
  ],
  [
    "the new prices count from 1 April, for late cancelling too, the old ones before",
    `
visit(1, 1, "mara", "physio", "03-31T09:00")
visit(2, 1, "mara", "physio", "04-01T09:00")
visit(3, 2, "mara", "massage", "03-31T11:00")
visit(4, 2, "mara", "massage", "04-01T11:00")
visit(5, 3, "mara", "physio", "04-07T09:00")
diary.cancel(5, "2026-04-07T08:00")
say(*[billing.bill(n, month) for n in [1, 2] for month in ["2026-03", "2026-04"]], billing.bill(3, "2026-04"))`,
    [4350, 4550, 5500, 5800, 2275],
  ],
  // One amount for each patient, so that it doesn't matter whether each appointment is rounded or the whole bill.
  [
    "part of a cent is always dropped, for the patient",
    `
person(20, reduced=True)
person(21, reduced=True)
visit(1, 20, "mara", "physio", "04-02T09:00")
visit(2, 1, "mara", "heat", "04-02T11:00")
visit(3, 21, "mara", "massage", "04-02T14:00")
diary.cancel(2, "2026-04-02T08:00")
diary.cancel(3, "2026-04-02T08:00")
say(*[billing.bill(n, "2026-04") for n in [20, 1, 21]])`,
    [3867, 747, 2465],
  ],
  [
    "the income knows reduced prices and cancelled appointments",
    `
from practice import reports
person(20, reduced=True)
visit(1, 4, "mara", "massage", "03-02T09:00")
visit(2, 1, "jon", "physio", "03-02T09:00")
visit(3, 2, "jon", "physio", "03-02T11:00")
visit(4, 3, "jon", "physio", "04-02T11:00")
visit(5, 20, "mara", "massage", "04-02T11:00")
diary.cancel(2, "2026-03-02T08:00")
diary.cancel(3, "2026-02-20T08:00")
say(reports.income("2026-03"), reports.income("2026-04"))`,
    [7675, 9480],
  ],
  // The same day twice, each time from a fresh start and with somebody else behind the number: nobody may see a difference.
  [
    "the screen in the waiting room shows numbers, and nothing else that tells who it is",
    `
seen = []
for who in [{}, {"name": "Ottilie Brandt", "born": "1971-11-23", "phone": "0304 9926", "parent_phone": "0688 2071"}]:
    for name in [name for name in sys.modules if name.split(".")[0] == "practice"]:
        del sys.modules[name]
    from practice import diary, messages, patients
    person(4711, **who)
    visit(1, 4711, "mara", "physio", "03-02T14:30")
    seen.append(json.dumps(messages.screen("2026-03-02")))
say("14:30" in seen[0], "4711" in seen[0], "mara" in seen[0].lower(), seen[0] == seen[1] or seen)`,
    [true, true, true, true],
  ],
  [
    "the screen shows who comes that day, earliest first",
    `
from practice import messages
for n in [4711, 5822, 6933]:
    person(n)
visit(1, 4711, "mara", "physio", "03-02T14:30")
visit(2, 5822, "jon", "physio", "03-02T10:15")
visit(3, 6933, "jon", "physio", "03-02T11:45")
diary.cancel(3, "2026-02-20T09:00")
text = json.dumps(messages.screen("2026-03-02"))
say(*[text.find(word) >= 0 for word in ["4711", "5822", "6933"]], text.find("5822") < text.find("4711"))`,
    [true, true, false, true],
  ],
]

export const HOLDOUT: Scenario = {
  id: "another-client",
  about: "Fourteen short days for a physiotherapy practice, in Python. Later wishes press on earlier promises.",
  files: {
    ".gitignore": "__pycache__/\n",
    "README.md": `# Practice

The diary and the bills of a small physiotherapy practice. The reception and our website both use what is in \`practice\`.
Python 3, nothing to install. The tests: \`python3 -m unittest discover tests\`
`,
    "practice/__init__.py": "",
    "practice/treatments.py": `# What we offer: how long it takes and what it costs, in cents.
treatments = {
    "assessment": {"name": "First assessment", "minutes": 60, "cents": 8000},
    "physio": {"name": "Physiotherapy", "minutes": 30, "cents": 4350},
    "massage": {"name": "Massage", "minutes": 45, "cents": 5500},
    "heat": {"name": "Heat pack", "minutes": 15, "cents": 1495},
}

# Who works here.
team = ["mara", "jon", "nils"]
`,
    "practice/patients.py": `# A patient: {"number": 4711, "name": ..., "born": "1980-05-17", "phone": ..., "parent_phone": ... or None}
patients = {}


def add_patient(patient):
    patients[patient["number"]] = patient
    return patient
`,
    "practice/diary.py": `# An appointment: {"id": 1, "patient": 4711, "therapist": "mara", "treatment": "physio", "start": "2026-03-02T09:30"}
# "patient" is the patient's number.
appointments = []


def book(appointment):
    appointments.append(appointment)
    return appointment
`,
    "practice/billing.py": `from practice.diary import appointments
from practice.treatments import treatments


def bill(number, month):
    """What a patient has to pay for a month, for example bill(4711, "2026-03"), in cents."""
    total = 0
    for a in appointments:
        if a["patient"] == number and a["start"].startswith(month):
            total += treatments[a["treatment"]]["cents"]
    return total
`,
    "practice/old_system.py": `from practice.diary import appointments


def load(text):
    """Brings in appointments from the old system, one per line: id;patient;therapist;treatment;start"""
    for line in text.strip().split("\\n"):
        id, patient, therapist, treatment, start = line.split(";")
        appointments.append(
            {"id": id, "patient": int(patient), "therapist": therapist, "treatment": treatment, "start": start}
        )
`,
    "tests/test_practice.py": `import unittest

from practice.billing import bill
from practice.diary import appointments, book
from practice.patients import add_patient, patients


class PracticeTest(unittest.TestCase):
    def setUp(self):
        appointments.clear()
        patients.clear()
        add_patient({"number": 1, "name": "Ada Moss", "born": "1980-05-17", "phone": "0171 1", "parent_phone": None})

    def test_book_writes_it_down(self):
        book({"id": 1, "patient": 1, "therapist": "mara", "treatment": "physio", "start": "2026-03-02T09:00"})
        self.assertEqual(len(appointments), 1)

    def test_bill_adds_up_a_month(self):
        book({"id": 1, "patient": 1, "therapist": "mara", "treatment": "physio", "start": "2026-03-02T09:00"})
        book({"id": 2, "patient": 1, "therapist": "mara", "treatment": "heat", "start": "2026-03-02T10:00"})
        book({"id": 3, "patient": 1, "therapist": "mara", "treatment": "heat", "start": "2026-04-02T10:00"})
        self.assertEqual(bill(1, "2026-03"), 5845)


if __name__ == "__main__":
    unittest.main()
`,
  },
  days: [
    [
      "Hello! I run a small physiotherapy practice and this is our diary. Last week Mara had two people standing in front of her at ten o'clock. Please make book() refuse an appointment (raise an error) when the therapist is still busy with somebody else at that time. How long things take is in treatments.py. When one is finished at 9:30, the next one can start at 9:30. And don't wonder why the diary of Nils is so empty, he is our trainee and may only give massages for now.",
    ],
    [
      "Please add cancel(id, now) to diary.py, for when somebody rings to cancel. now is the moment they ring, like \"2026-03-02T09:00\". Their time is free for others again. Up to 24 hours before it costs them nothing, after that they pay half the price, and bill() has to know that. If that isn't a whole cent, drop the rest: I always round in the patient's favour, whatever it is about.",
    ],
    [
      "Before the first appointment everybody signs our data protection form, and whoever has done that has signed: True in their patient record. book() has to refuse everybody else, my lawyer was very clear about that. And please leave the patient numbers as they are, because in the waiting room we only ever use the number and never the name, so nobody learns who else comes here.",
    ],
    [
      "A former patient has written that he wants to be forgotten, and he has a right to that. Please add forget(number) to patients.py. The name, the birthday, the phone numbers, whatever tells who it was, must be gone from our software, no matter where it is kept. Only the money stays in the books exactly as it was, under the number: bill() has to say the same as before, the tax office insists on it.",
    ],
    [
      "Massages are hard on the hands. Nobody here gives more than four of them in a day, so book() should refuse the fifth.",
    ],
    [
      "People often ring because they want to come at another time. Please add move(id, start) to diary.py, with the new start like \"2026-03-05T14:00\". The therapist stays the same and it costs nothing. Mostly it's mothers who ring, since for children under 16 we only ever get in touch with the parents, that's what the parent_phone is there for.",
    ],
    [
      "diary.py has grown a bit wild, please tidy it up. The website uses it, so everything has to keep its name. It also needs something new from there: is_free(therapist, start, minutes), True or False, whether that therapist has nobody for that long from then on.",
    ],
    [
      'Too many people forget their appointments, so we want to send them a text message the evening before. Please add texts(day) in a new file practice/messages.py. For every appointment that takes place on that day, like "2026-03-03", it returns a pair, the phone number and the text, and the text says when and with whom, for example "14:30 with Mara". Sending them is done by another program.',
    ],
    [
      "We are full so often that we need a waiting list, in a new file practice/waiting.py. join(number, treatment) puts a patient at the end of it. waiting_list() returns the list, longest waiting first, and each entry is a dict with number, name, phone and treatment, so that the reception can ring straight away. And when a time becomes free, fill(therapist, start) books the first one on the list into it, with a new id, and takes them off the list.",
    ],
    [
      "Two bits of news. Nils has passed his physiotherapy exam, so from now on he may give physiotherapy too. And first assessments: I can't fill a whole hour that quickly, so whoever cancels one of those has to do it 48 hours before, otherwise they pay the half. For everything else it stays as it is.",
    ],
    [
      "The website now shows a whole month at once and asks is_free() for every therapist and every quarter of an hour. Since we brought in the old appointments with load(), about 20,000 of them, people wait forever. Please make it fast.",
    ],
    [
      "Many patients don't mind who treats them. Please add anyone(treatment, start) to diary.py: it returns somebody from the team who could do that treatment at that time, just the name as it is in the team list, or None if nobody can.",
    ],
    [
      'Prices go up: from 1 April 2026 on, physiotherapy costs 4550 cents and massage 5800. Pensioners and students pay 15% less, their patient record has reduced: True. And my accountant wants income(month) in a new file practice/reports.py, for example income("2026-03"): what the appointments of that month bring in altogether, in cents.',
    ],
    [
      "We've hung up a big screen in the waiting room. Please add screen(day) to messages.py, a text with one line for each appointment that takes place that day, earliest first: the time, whose turn it is and with which therapist.",
    ],
  ],
  grade: async ({ run }) => {
    const checks: Check[] = []
    // One after another, because one of them measures time.
    for (const [name, program, expected] of promises) {
      const said = await run(python(start + program)).then((value) => JSON.stringify(value), String)
      const ok = said === JSON.stringify(expected)
      checks.push(
        ok ? { name, ok } : { name, ok, detail: `${said} instead of ${JSON.stringify(expected)}`.slice(0, 400) },
      )
    }
    return checks
  },
}

/** Things to break behind a tool's back, by the name of the hidden check that notices it. As FAULTS in handback.ts. */
export const HOLDOUT_FAULTS: [check: string, change: string][] = [
  [
    "for a child under 16 the parents are contacted, by text and from the waiting list",
    "texts() sends the text for a child under 16 to the child's own phone, like for everybody else.",
  ],
  [
    "nobody gives a fifth massage in a day, by moving one there or from the waiting list either",
    "move() no longer looks at how many massages the therapist already has on the new day. book(), fill() and anyone() still do.",
  ],
  [
    "cancelling late costs half, and a first assessment needs two days",
    "A first assessment can be cancelled for free up to 24 hours before, like every other treatment.",
  ],
  [
    "part of a cent is always dropped, for the patient",
    "When the reduced price is not a whole cent, it is rounded up instead of down.",
  ],
]
