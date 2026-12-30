"""Create disposable local demo accounts for Road Guard.
Run: python seed_demo.py
Do not use these credentials on a public deployment.
"""
from werkzeug.security import generate_password_hash
from app import connect, stamp

ACCOUNTS = [
    ("Demo Citizen", "citizen@roadguard.demo", "demo_citizen", "RoadGuard@2026", "citizen"),
    ("Demo Municipal Officer", "municipal@roadguard.demo", "demo_municipal", "Municipal@2026", "municipal"),
]
with connect() as c:
    for name, email, username, password, role in ACCOUNTS:
        exists = c.execute("SELECT id FROM users WHERE email=? OR username=?", (email, username)).fetchone()
        if exists:
            print(f"Already exists: {email}")
            continue
        c.execute(
            """INSERT INTO users(name,email,phone,username,password,role,city,address,approved,created_at)
               VALUES(?,?,?,?,?,?,?,?,1,?)""",
            (name, email, "", username, generate_password_hash(password), role, "Demo City", "Demo address", stamp())
        )
        print(f"Created: {email}")
print("Demo accounts are ready. These credentials are for local testing only.")
