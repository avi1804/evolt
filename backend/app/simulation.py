from random import Random

from sqlalchemy import func, select

from .models import Point, Station, StatusEvent, now

OPERATORS = ("VoltGrid", "LoopCharge", "Kinetic EV", "PulsePoint")
LOCATIONS = (
    ("SG Highway Hub", "Bodakdev", 23.0411, 72.5131),
    ("University Chargepoint", "Navrangpura", 23.0371, 72.5525),
    ("Kankaria Chargepoint", "Maninagar", 22.9999, 72.6062),
    ("Riverfront Charging Hub", "Paldi", 23.0128, 72.5767),
    ("Prahlad Nagar Hub", "Prahlad Nagar", 23.0125, 72.5122),
    ("Thaltej Crossroads", "Thaltej", 23.0511, 72.5045),
    ("Science City Chargepoint", "Sola", 23.0786, 72.5017),
    ("Shilaj Charging Hub", "Shilaj", 23.0585, 72.4733),
    ("Bopal Junction", "Bopal", 23.0288, 72.4612),
    ("Ambli Chargepoint", "Ambli", 23.0146, 72.4828),
    ("Satellite Charging Hub", "Satellite", 23.0307, 72.5245),
    ("Shyamal Circle Hub", "Shyamal", 23.0175, 72.5301),
    ("Vastrapur Lake Hub", "Vastrapur", 23.0359, 72.5302),
    ("Mithakhali Chargepoint", "Ellisbridge", 23.0301, 72.5624),
    ("Shahibaug Charging Hub", "Shahibaug", 23.0647, 72.5942),
    ("Motera Chargepoint", "Motera", 23.0962, 72.5965),
    ("Ranip Junction", "Ranip", 23.0852, 72.5718),
    ("Chandkheda Charging Hub", "Chandkheda", 23.1192, 72.5767),
    ("Vastral Chargepoint", "Vastral", 22.9954, 72.6578),
    ("CTM Charging Hub", "Amraiwadi", 22.9993, 72.6325),
)

TRANSITIONS = {
    "available": ("charging", "reserved", "faulted", "maintenance", "offline"),
    "reserved": ("available", "charging", "faulted", "offline"),
    "charging": ("available", "faulted", "offline"),
    "maintenance": ("available", "offline"),
    "faulted": ("maintenance", "available", "offline"),
    "offline": ("available", "maintenance"),
}


def seed_database(session, seed: int):
    if session.scalar(select(Station.id).limit(1)) is not None:
        return
    rng = Random(seed)
    for index, (name, area, lat, lng) in enumerate(LOCATIONS):
        station = Station(
            id=f"EV-{index + 1:03}", name=name, area=area,
            operator=OPERATORS[index % len(OPERATORS)], lat=lat, lng=lng,
            rate=14 + index % 7, site_kw=120 if index % 4 == 0 else 90,
        )
        powers = (60, 60, 30, 22) if index == 0 else (60, 30, 22, 7.4)
        statuses = rng.choices(
            ("available", "charging", "reserved", "faulted", "maintenance", "offline"),
            weights=(50, 24, 11, 5, 5, 5), k=4,
        )
        if index < 4:
            statuses = (
                ("available", "charging", "available", "faulted"),
                ("charging", "available", "reserved", "available"),
                ("charging", "reserved", "charging", "charging"),
                ("available", "available", "charging", "available"),
            )[index]
        for channel, (power, status) in enumerate(zip(powers, statuses), start=1):
            station.points.append(Point(
                id=f"{station.id}-{channel}", connector="CCS2" if power >= 30 else "Type 2",
                kw=power, status=status,
            ))
        session.add(station)


def change_status(session, point: Point, status: str, source: str):
    if point.status == status:
        return
    if status not in TRANSITIONS[point.status]:
        raise ValueError("That status change is unavailable from the current state.")
    point.status = status
    point.updated_at = now()
    session.add(StatusEvent(point_id=point.id, status=status, source=source))


def tick(session, seed: int):
    sequence = session.scalar(select(func.max(StatusEvent.id))) or 0
    points = session.scalars(select(Point).order_by(Point.id)).all()
    if points:
        rng = Random(seed + sequence)
        point = rng.choice(points)
        choices = TRANSITIONS[point.status]
        if point.status == "available":
            choices = ("charging", "charging", "reserved", "faulted")
        change_status(session, point, rng.choice(choices), "simulation")
