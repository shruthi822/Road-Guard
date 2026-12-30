"""Create/update disposable local demo accounts. Run: python seed_demo.py
These credentials are for local testing only; never use them on a public deployment.
"""
from werkzeug.security import generate_password_hash
from app import connect, stamp

ACCOUNTS = [
    ("Demo Citizen", "citizen@roadguard.demo", "demo_citizen", "RoadGuard@2026", "citizen"),
    ("Demo Municipal Officer", "municipal@roadguard.demo", "demo_municipal", "Municipal@2026", "municipal"),
]
with connect() as c:
    for name, email, username, password, role in ACCOUNTS:
        row = c.execute("SELECT id FROM users WHERE email=? OR username=?", (email, username)).fetchone()
        if row:
            c.execute("UPDATE users SET name=?,email=?,username=?,password=?,role=?,city=?,approved=1 WHERE id=?",
                      (name,email,username,generate_password_hash(password),role,"Demo City",row["id"]))
            print(f"Updated demo account: {email}")
        else:
            c.execute("INSERT INTO users(name,email,phone,username,password,role,city,address,approved,created_at) VALUES(?,?,?,?,?,?,?,?,1,?)",
                      (name,email,"",username,generate_password_hash(password),role,"Demo City","Demo address",stamp()))
            print(f"Created demo account: {email}")
print("Demo accounts ready. Local testing only.")
