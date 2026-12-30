import os, sqlite3, uuid
from pathlib import Path
from datetime import datetime
from functools import wraps
from contextlib import contextmanager
from flask import Flask, request, jsonify, session, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename

ROOT = Path(__file__).parent
DB_PATH = ROOT / "road_guard.db"
UPLOAD_DIR = ROOT / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
app = Flask(__name__, static_folder="static")
app.secret_key = os.getenv("SECRET_KEY", "development-only-change-before-deployment")
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE","0")=="1")
app.config["MAX_CONTENT_LENGTH"] = 30 * 1024 * 1024
CATEGORIES = ["Potholes", "Road cracks and damaged roads", "Footpath and sidewalk damage", "Drainage blockage", "Waterlogging and flooding", "Garbage dumping", "Overflowing public bins", "Streetlight failure", "Exposed wires and electrical hazards", "Damaged electric poles", "Water pipeline leakage", "Sewage overflow", "Public toilet and sanitation", "Stray animal issues", "Fallen trees and blocked roads", "Traffic signal damage", "Other civic issues"]
DEPARTMENTS = {
    "Potholes":"Roads and Engineering", "Road cracks and damaged roads":"Roads and Engineering",
    "Footpath and sidewalk damage":"Roads and Engineering", "Drainage blockage":"Drainage Department",
    "Waterlogging and flooding":"Drainage Department", "Garbage dumping":"Solid Waste Management",
    "Overflowing public bins":"Solid Waste Management", "Streetlight failure":"Electrical Department",
    "Exposed wires and electrical hazards":"Electrical Department", "Damaged electric poles":"Electrical Department",
    "Water pipeline leakage":"Water Supply Department", "Sewage overflow":"Sewerage Department",
    "Public toilet and sanitation":"Public Health and Sanitation", "Stray animal issues":"Veterinary / Animal Control",
    "Fallen trees and blocked roads":"Horticulture and Disaster Response", "Traffic signal damage":"Traffic Engineering",
    "Other civic issues":"General Civic Services"
}
CLASSIFICATION_RULES = [
    ("Potholes", ["pothole", "crater", "deep hole", "road hole"]),
    ("Road cracks and damaged roads", ["road crack", "broken road", "damaged road", "road surface", "uneven road"]),
    ("Footpath and sidewalk damage", ["footpath", "sidewalk", "pavement", "pedestrian path"]),
    ("Drainage blockage", ["blocked drain", "drain blocked", "clogged drain", "drainage blockage", "manhole blocked"]),
    ("Waterlogging and flooding", ["waterlogging", "water logging", "flooded", "flooding", "stagnant water"]),
    ("Garbage dumping", ["garbage", "trash", "waste dumped", "rubbish", "litter"]),
    ("Overflowing public bins", ["overflowing bin", "bin overflow", "dustbin full", "garbage bin"]),
    ("Streetlight failure", ["streetlight", "street light", "lamp post light", "no light", "dark street"]),
    ("Exposed wires and electrical hazards", ["exposed wire", "hanging wire", "electric wire", "live wire", "sparking"]),
    ("Damaged electric poles", ["electric pole", "power pole", "leaning pole", "broken pole"]),
    ("Water pipeline leakage", ["water leak", "pipe leak", "pipeline leak", "burst pipe"]),
    ("Sewage overflow", ["sewage", "sewer overflow", "drain overflow", "sewer leak"]),
    ("Public toilet and sanitation", ["public toilet", "community toilet", "toilet dirty", "urinal"]),
    ("Stray animal issues", ["stray dog", "stray cattle", "street dog", "animal bite", "stray animal"]),
    ("Fallen trees and blocked roads", ["fallen tree", "tree fallen", "tree blocking", "branch fallen"]),
    ("Traffic signal damage", ["traffic signal", "signal not working", "traffic light"])
]
def classify_issue(title, description):
    text = (str(title or "") + " " + str(description or "")).lower()
    for category, keywords in CLASSIFICATION_RULES:
        if any(word in text for word in keywords):
            return {"category": category, "department": DEPARTMENTS[category], "method": "keyword_triage", "needs_review": True}
    return {"category": "Other civic issues", "department": DEPARTMENTS["Other civic issues"], "method": "manual_review", "needs_review": True}
STATUSES = ["Submitted","Under Review","Assigned","Work in Progress","Resolved – Awaiting Citizen Verification","Partially Resolved","Reopened","Closed"]
def stamp(): return datetime.utcnow().isoformat(timespec="seconds")+"Z"
@contextmanager
def connect():
    c = sqlite3.connect(DB_PATH, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    c.execute("PRAGMA busy_timeout=30000")
    try:
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()
def init_db():
    with connect() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, city TEXT NOT NULL, address TEXT, approved INTEGER DEFAULT 1, preferred_language TEXT NOT NULL DEFAULT 'en', created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS complaints(id INTEGER PRIMARY KEY, public_id TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, severity TEXT NOT NULL, latitude REAL, longitude REAL, location_text TEXT, department TEXT, assignee TEXT, status TEXT NOT NULL DEFAULT 'Submitted', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY, complaint_id INTEGER NOT NULL REFERENCES complaints(id), filename TEXT NOT NULL, kind TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'original');
        CREATE TABLE IF NOT EXISTS media_comments(id INTEGER PRIMARY KEY, media_id INTEGER NOT NULL REFERENCES media(id), user_id INTEGER NOT NULL REFERENCES users(id), comment TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS media_reactions(id INTEGER PRIMARY KEY, media_id INTEGER NOT NULL REFERENCES media(id), user_id INTEGER NOT NULL REFERENCES users(id), outcome TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(media_id,user_id));
        CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, complaint_id INTEGER NOT NULL REFERENCES complaints(id), status TEXT NOT NULL, note TEXT, actor_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, complaint_id INTEGER NOT NULL REFERENCES complaints(id), user_id INTEGER NOT NULL REFERENCES users(id), outcome TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), message TEXT NOT NULL, read INTEGER DEFAULT 0, created_at TEXT NOT NULL);
        """)
        columns={row["name"] for row in c.execute("PRAGMA table_info(users)")}
        if "preferred_language" not in columns:
            c.execute("ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en'")
def user():
    if not session.get("uid"): return None
    with connect() as c: return c.execute("SELECT id,name,email,role,city,approved,preferred_language FROM users WHERE id=?",(session["uid"],)).fetchone()
def require(role_name=None):
    def deco(fn):
        @wraps(fn)
        def inner(*a,**k):
            u=user()
            if not u: return jsonify(error="Login required"),401
            if u["role"]=="municipal" and not u["approved"]: return jsonify(error="Municipal account awaiting approval"),403
            if role_name and u["role"]!=role_name: return jsonify(error="Forbidden"),403
            return fn(*a,**k)
        return inner
    return deco
def notify(uid, message, c=None):
    if c is not None:
        c.execute("INSERT INTO notifications(user_id,message,created_at) VALUES(?,?,?)", (uid, message, stamp()))
    else:
        with connect() as db_conn:
            db_conn.execute("INSERT INTO notifications(user_id,message,created_at) VALUES(?,?,?)", (uid, message, stamp()))
def pack(c,r):
    d=dict(r)
    citizen=c.execute("SELECT name,city FROM users WHERE id=?",(r["user_id"],)).fetchone()
    d["citizen"]=dict(citizen) if citizen else {}
    d["media"]=[dict(x) for x in c.execute("SELECT id,filename,kind,stage FROM media WHERE complaint_id=?",(r["id"],))]
    d["history"]=[dict(x) for x in c.execute("SELECT status,note,created_at FROM history WHERE complaint_id=? ORDER BY id",(r["id"],))]
    d["feedback"]=[dict(x) for x in c.execute("SELECT outcome,note,created_at FROM feedback WHERE complaint_id=? ORDER BY id",(r["id"],))]
    return d
@app.get("/")
def index(): return send_from_directory("static","index.html")
@app.post("/api/register")
def register():
    d=request.get_json(silent=True) or {}
    for k in ("name","email","username","password","role","city"):
        if not str(d.get(k,"")).strip(): return jsonify(error=f"{k} is required"),400
    if d["role"] not in ("citizen","municipal"): return jsonify(error="Invalid role"),400
    if len(d["password"])<8: return jsonify(error="Password must be at least 8 characters"),400
    try:
        with connect() as c:
            c.execute("INSERT INTO users(name,email,phone,username,password,role,city,address,approved,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",(d["name"],d["email"].lower(),d.get("phone",""),d["username"],generate_password_hash(d["password"]),d["role"],d["city"],d.get("address",""),0 if d["role"]=="municipal" else 1,stamp()))
        return jsonify(message="Registered. Municipal accounts require approval."),201
    except sqlite3.IntegrityError: return jsonify(error="Email or username already exists"),409
@app.post("/api/login")
def login():
    d=request.get_json(silent=True) or {}; ident=d.get("identity","")
    with connect() as c: r=c.execute("SELECT * FROM users WHERE lower(email)=lower(?) OR username=?",(ident,ident)).fetchone()
    if not r or not check_password_hash(r["password"],d.get("password","")): return jsonify(error="Invalid credentials"),401
    if r["role"]=="municipal" and not r["approved"]: return jsonify(error="Municipal account awaiting approval"),403
    session.clear(); session["uid"]=r["id"]; return jsonify(user=dict(user()))
@app.post("/api/logout")
def logout(): session.clear(); return jsonify(ok=True)
@app.get("/api/me")
@require()
def me(): return jsonify(user=dict(user()))
@app.post("/api/classify")
@require("citizen")
def classify():
    d=request.get_json(silent=True) or {}
    result=classify_issue(d.get("title",""),d.get("description",""))
    return jsonify(**result, message="Automatic text triage suggestion. Municipal staff should review the category before dispatch.")
@app.post("/api/complaints")
@require("citizen")
def create_complaint():
    d=request.form; title=d.get("title","").strip(); desc=d.get("description","").strip()
    if not title or not desc: return jsonify(error="Title and description required"),400
    cat=d.get("category","Auto detect"); sev=d.get("severity","Medium")
    if cat=="Auto detect" or cat not in CATEGORIES:
        triage=classify_issue(title,desc); cat=triage["category"]
    if sev not in ("Low","Medium","High","Critical"): return jsonify(error="Invalid severity"),400
    try: lat=float(d["latitude"]) if d.get("latitude") else None; lon=float(d["longitude"]) if d.get("longitude") else None
    except ValueError: return jsonify(error="Invalid coordinates"),400
    pid="RG-"+datetime.utcnow().strftime("%y%m%d")+"-"+uuid.uuid4().hex[:6].upper(); ts=stamp()
    with connect() as c:
        cur=c.execute("INSERT INTO complaints(public_id,user_id,title,description,category,severity,latitude,longitude,location_text,department,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",(pid,session["uid"],title,desc,cat,sev,lat,lon,d.get("location_text",""),DEPARTMENTS[cat],"Submitted",ts,ts)); cid=cur.lastrowid
        c.execute("INSERT INTO history(complaint_id,status,note,actor_id,created_at) VALUES(?,?,?,?,?)",(cid,"Submitted","Complaint submitted",session["uid"],ts))
        for f in request.files.getlist("media"):
            ext=f.filename.rsplit(".",1)[-1].lower() if "." in f.filename else ""
            if ext not in {"png","jpg","jpeg","webp","mp4","mov","webm"}: continue
            name=uuid.uuid4().hex+"."+ext; f.save(UPLOAD_DIR/name); c.execute("INSERT INTO media(complaint_id,filename,kind) VALUES(?,?,?)",(cid,name,"video" if ext in {"mp4","mov","webm"} else "image"))
        for m in c.execute("SELECT id FROM users WHERE role='municipal' AND approved=1").fetchall():
            notify(m["id"], f"New complaint {pid} ({sev})", c)
    return jsonify(complaint_id=pid),201
@app.get("/api/complaints")
@require()
def list_complaints():
    u=user()
    with connect() as c:
        if u["role"]=="citizen": rows=c.execute("SELECT * FROM complaints WHERE user_id=? ORDER BY id DESC",(u["id"],)).fetchall()
        else:
            sql="SELECT * FROM complaints WHERE 1=1"; args=[]
            for key in ("status","severity","category"):
                if request.args.get(key): sql+=f" AND {key}=?"; args.append(request.args[key])
            if request.args.get("search"): sql+=" AND (public_id LIKE ? OR title LIKE ?)"; args += ["%"+request.args["search"]+"%"]*2
            rows=c.execute(sql+" ORDER BY id DESC",args).fetchall()
        return jsonify(complaints=[pack(c,r) for r in rows])
@app.patch("/api/complaints/<pid>")
@require("municipal")
def update(pid):
    d=request.get_json(silent=True) or {}; status=d.get("status")
    if status not in STATUSES: return jsonify(error="Invalid status"),400
    with connect() as c:
        r=c.execute("SELECT * FROM complaints WHERE public_id=?",(pid,)).fetchone()
        if not r: return jsonify(error="Not found"),404
        cat=d.get("category",r["category"]); cat=cat if cat in CATEGORIES else r["category"]
        c.execute("UPDATE complaints SET status=?,category=?,department=?,assignee=?,updated_at=? WHERE id=?",(status,cat,d.get("department",DEPARTMENTS[cat]),d.get("assignee",r["assignee"]),stamp(),r["id"]))
        c.execute("INSERT INTO history(complaint_id,status,note,actor_id,created_at) VALUES(?,?,?,?,?)",(r["id"],status,d.get("note","Updated by municipal team"),session["uid"],stamp()))
        notify(r["user_id"], f"Complaint {pid} updated: {status}", c)
    return jsonify(ok=True)
@app.post("/api/complaints/<pid>/resolution")
@require("municipal")
def resolve(pid):
    d=request.form
    stage=d.get("stage","after")
    if stage not in ("before","after"): return jsonify(error="Invalid evidence stage"),400
    files=[f for f in request.files.getlist("media") if f and f.filename]
    if not files: return jsonify(error="Upload at least one photo or video"),400
    saved=0
    with connect() as c:
        r=c.execute("SELECT * FROM complaints WHERE public_id=?",(pid,)).fetchone()
        if not r: return jsonify(error="Not found"),404
        for f in files:
            ext=f.filename.rsplit(".",1)[-1].lower() if "." in f.filename else ""
            if ext not in {"png","jpg","jpeg","webp","mp4","mov","webm"}: continue
            name=uuid.uuid4().hex+"."+ext
            f.save(UPLOAD_DIR/name)
            c.execute("INSERT INTO media(complaint_id,filename,kind,stage) VALUES(?,?,?,?)",(r["id"],name,"video" if ext in {"mp4","mov","webm"} else "image",stage))
            saved+=1
        if not saved: return jsonify(error="No supported image or video was uploaded"),400
        if stage=="after":
            status="Resolved – Awaiting Citizen Verification"
            c.execute("UPDATE complaints SET status=?,updated_at=? WHERE id=?",(status,stamp(),r["id"]))
            c.execute("INSERT INTO history(complaint_id,status,note,actor_id,created_at) VALUES(?,?,?,?,?)",(r["id"],status,d.get("description","Repair work completed"),session["uid"],stamp()))
            notify(r["user_id"], f"Municipal repair proof uploaded for {pid}. Please review the photos or video and share your feedback.", c)
        else:
            notify(r["user_id"], f"Municipal team uploaded before-repair evidence for {pid}.", c)
    return jsonify(ok=True,uploaded=saved,stage=stage)
@app.post("/api/complaints/<pid>/feedback")
@require("citizen")
def feedback(pid):
    d=request.get_json(silent=True) or {}; outcome=d.get("outcome")
    if outcome not in ("Completely Solved","Partially Solved","Not Solved"): return jsonify(error="Invalid feedback"),400
    with connect() as c:
        r=c.execute("SELECT * FROM complaints WHERE public_id=? AND user_id=?",(pid,session["uid"])).fetchone()
        if not r: return jsonify(error="Not found"),404
        if r["status"]!="Resolved – Awaiting Citizen Verification": return jsonify(error="Not awaiting verification"),409
        status="Closed" if outcome=="Completely Solved" else "Reopened"
        c.execute("INSERT INTO feedback(complaint_id,user_id,outcome,note,created_at) VALUES(?,?,?,?,?)",(r["id"],session["uid"],outcome,d.get("note",""),stamp()))
        c.execute("UPDATE complaints SET status=?,updated_at=? WHERE id=?",(status,stamp(),r["id"]))
        c.execute("INSERT INTO history(complaint_id,status,note,actor_id,created_at) VALUES(?,?,?,?,?)",(r["id"],status,outcome,session["uid"],stamp()))
        for m in c.execute("SELECT id FROM users WHERE role='municipal' AND approved=1").fetchall():
            notify(m["id"], f"{pid}: citizen feedback {outcome}", c)
    return jsonify(status=status)
@app.get("/api/community/feed")
@require("citizen")
def community_feed():
    with connect() as c:
        u=c.execute("SELECT city FROM users WHERE id=?",(session["uid"],)).fetchone()
        rows=c.execute("""SELECT co.* FROM complaints co JOIN users owner ON owner.id=co.user_id
            WHERE lower(trim(owner.city))=lower(trim(?))
            AND EXISTS(SELECT 1 FROM media m WHERE m.complaint_id=co.id AND m.stage='after')
            ORDER BY co.updated_at DESC LIMIT 100""",(u["city"],)).fetchall()
        result=[]
        for r in rows:
            item=pack(c,r)
            item["media"]=[dict(x) for x in c.execute("SELECT id,filename,kind,stage FROM media WHERE complaint_id=? ORDER BY id",(r["id"],))]
            for m in item["media"]:
                m["comments"]=[dict(x) for x in c.execute("SELECT mc.id,mc.comment,mc.created_at,u.name AS author,u.role FROM media_comments mc JOIN users u ON u.id=mc.user_id WHERE mc.media_id=? ORDER BY mc.id",(m["id"],))]
                m["reaction_counts"]={x["outcome"]:x["total"] for x in c.execute("SELECT outcome,COUNT(*) AS total FROM media_reactions WHERE media_id=? GROUP BY outcome",(m["id"],))}
                mine=c.execute("SELECT outcome FROM media_reactions WHERE media_id=? AND user_id=?",(m["id"],session["uid"])).fetchone()
                m["my_reaction"]=mine["outcome"] if mine else None
            result.append(item)
    return jsonify(complaints=result)
def community_media_access(c, media_id, uid):
    return c.execute("""SELECT m.stage,owner.city AS owner_city,viewer.city AS viewer_city
        FROM media m JOIN complaints co ON co.id=m.complaint_id
        JOIN users owner ON owner.id=co.user_id JOIN users viewer ON viewer.id=?
        WHERE m.id=?""",(uid,media_id)).fetchone()
@app.get("/api/media/<int:media_id>/comments")
@require()
def list_media_comments(media_id):
    u=user()
    with connect() as c:
        m=community_media_access(c,media_id,u["id"])
        if not m or (u["role"]=="citizen" and (m["stage"]!="after" or m["owner_city"].strip().lower()!=m["viewer_city"].strip().lower())): return jsonify(error="Not found"),404
        rows=c.execute("SELECT mc.id,mc.comment,mc.created_at,u.name AS author,u.role FROM media_comments mc JOIN users u ON u.id=mc.user_id WHERE mc.media_id=? ORDER BY mc.id",(media_id,)).fetchall()
    return jsonify(comments=[dict(x) for x in rows])
@app.post("/api/media/<int:media_id>/comments")
@require("citizen")
def add_media_comment(media_id):
    d=request.get_json(silent=True) or {}
    comment=str(d.get("comment","")).strip()
    if not comment or len(comment)>1000: return jsonify(error="Comment must contain 1 to 1000 characters"),400
    with connect() as c:
        m=community_media_access(c,media_id,session["uid"])
        if not m or m["stage"]!="after" or m["owner_city"].strip().lower()!=m["viewer_city"].strip().lower(): return jsonify(error="This post is not available in your city"),404
        cur=c.execute("INSERT INTO media_comments(media_id,user_id,comment,created_at) VALUES(?,?,?,?)",(media_id,session["uid"],comment,stamp()))
        owner=c.execute("SELECT co.user_id,co.public_id FROM media m JOIN complaints co ON co.id=m.complaint_id WHERE m.id=?",(media_id,)).fetchone()
        if owner["user_id"]!=session["uid"]: notify(owner["user_id"],f"New community comment on complaint {owner['public_id']}.",c)
        municipal_ids=c.execute("SELECT id FROM users WHERE role='municipal' AND approved=1 AND lower(trim(city))=lower(trim(?))",(m["owner_city"],)).fetchall()
        for officer in municipal_ids: notify(officer["id"],f"New citizen comment on repair proof {owner['public_id']}.",c)
        row=c.execute("SELECT mc.id,mc.comment,mc.created_at,u.name AS author,u.role FROM media_comments mc JOIN users u ON u.id=mc.user_id WHERE mc.id=?",(cur.lastrowid,)).fetchone()
    return jsonify(comment=dict(row)),201
@app.post("/api/media/<int:media_id>/reaction")
@require("citizen")
def react_to_media(media_id):
    d=request.get_json(silent=True) or {}
    outcome=d.get("outcome")
    if outcome not in ("Completely Solved","Partially Solved","Not Solved"): return jsonify(error="Invalid reaction"),400
    with connect() as c:
        m=community_media_access(c,media_id,session["uid"])
        if not m or m["stage"]!="after" or m["owner_city"].strip().lower()!=m["viewer_city"].strip().lower(): return jsonify(error="This post is not available in your city"),404
        c.execute("""INSERT INTO media_reactions(media_id,user_id,outcome,created_at,updated_at) VALUES(?,?,?,?,?)
            ON CONFLICT(media_id,user_id) DO UPDATE SET outcome=excluded.outcome,updated_at=excluded.updated_at""",(media_id,session["uid"],outcome,stamp(),stamp()))
        owner=c.execute("SELECT co.user_id,co.public_id FROM media m JOIN complaints co ON co.id=m.complaint_id WHERE m.id=?",(media_id,)).fetchone()
        if owner["user_id"]!=session["uid"]: notify(owner["user_id"],f"A citizen reacted to the repair proof for {owner['public_id']}.",c)
        municipal_ids=c.execute("SELECT id FROM users WHERE role='municipal' AND approved=1 AND lower(trim(city))=lower(trim(?))",(m["owner_city"],)).fetchall()
        for officer in municipal_ids: notify(officer["id"],f"New citizen reaction on repair proof {owner['public_id']}.",c)
        counts={x["outcome"]:x["total"] for x in c.execute("SELECT outcome,COUNT(*) AS total FROM media_reactions WHERE media_id=? GROUP BY outcome",(media_id,))}
    return jsonify(ok=True,my_reaction=outcome,reaction_counts=counts)
@app.get("/api/stats")
@require("municipal")
def stats():
    with connect() as c:
        counts={s:c.execute("SELECT COUNT(*) n FROM complaints WHERE status=?",(s,)).fetchone()["n"] for s in STATUSES}
        return jsonify(total=c.execute("SELECT COUNT(*) n FROM complaints").fetchone()["n"],counts=counts)
@app.get("/api/municipal/overview")
@require("municipal")
def municipal_overview():
    with connect() as c:
        by_department=[dict(x) for x in c.execute("SELECT COALESCE(department,'Unassigned') AS department, COUNT(*) AS total, SUM(CASE WHEN status='Closed' THEN 1 ELSE 0 END) AS closed, SUM(CASE WHEN status IN ('Submitted','Under Review','Reopened') THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status='Work in Progress' THEN 1 ELSE 0 END) AS in_progress FROM complaints GROUP BY department ORDER BY total DESC")]
        by_locality=[dict(x) for x in c.execute("SELECT COALESCE(NULLIF(location_text,''),'Location not specified') AS locality, COUNT(*) AS total FROM complaints GROUP BY locality ORDER BY total DESC LIMIT 12")]
        feedback=[dict(x) for x in c.execute("SELECT f.outcome,f.note,f.created_at,co.public_id,co.title,co.location_text,u.name AS citizen_name,co.department FROM feedback f JOIN complaints co ON co.id=f.complaint_id JOIN users u ON u.id=f.user_id ORDER BY f.id DESC LIMIT 100")]
        outcomes={x["outcome"]:x["total"] for x in c.execute("SELECT outcome,COUNT(*) AS total FROM feedback GROUP BY outcome")}
        municipal_city=c.execute("SELECT city FROM users WHERE id=?",(session["uid"],)).fetchone()["city"]
        discussion=[dict(x) for x in c.execute("""SELECT mc.comment,mc.created_at,u.name AS citizen_name,co.public_id,co.title,co.location_text
            FROM media_comments mc JOIN media m ON m.id=mc.media_id JOIN complaints co ON co.id=m.complaint_id
            JOIN users owner ON owner.id=co.user_id JOIN users u ON u.id=mc.user_id
            WHERE m.stage='after' AND lower(trim(owner.city))=lower(trim(?))
            ORDER BY mc.id DESC LIMIT 100""",(municipal_city,))]
        reaction_posts=[dict(x) for x in c.execute("""SELECT co.public_id,co.title,m.id AS media_id,
            SUM(CASE WHEN mr.outcome='Completely Solved' THEN 1 ELSE 0 END) AS completely_solved,
            SUM(CASE WHEN mr.outcome='Partially Solved' THEN 1 ELSE 0 END) AS partially_solved,
            SUM(CASE WHEN mr.outcome='Not Solved' THEN 1 ELSE 0 END) AS not_solved
            FROM media m JOIN complaints co ON co.id=m.complaint_id JOIN users owner ON owner.id=co.user_id
            LEFT JOIN media_reactions mr ON mr.media_id=m.id
            WHERE m.stage='after' AND lower(trim(owner.city))=lower(trim(?))
            GROUP BY co.public_id,co.title,m.id ORDER BY co.updated_at DESC LIMIT 100""",(municipal_city,))]
        return jsonify(by_department=by_department,by_locality=by_locality,feedback=feedback,feedback_totals=outcomes,discussion=discussion,reaction_posts=reaction_posts)
@app.get("/api/notifications")
@require()
def notifications():
    with connect() as c:
        rows=c.execute("SELECT id,message,read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50",(session["uid"],)).fetchall()
        unread=c.execute("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0",(session["uid"],)).fetchone()["n"]
    return jsonify(notifications=[dict(r) for r in rows],unread=unread)
@app.post("/api/notifications/read")
@require()
def mark_notifications_read():
    d=request.get_json(silent=True) or {}
    ids=d.get("ids")
    with connect() as c:
        if isinstance(ids,list) and ids:
            safe=[int(x) for x in ids if str(x).isdigit()]
            if safe:
                marks=",".join("?" for _ in safe)
                c.execute(f"UPDATE notifications SET read=1 WHERE user_id=? AND id IN ({marks})",[session["uid"]]+safe)
        else:
            c.execute("UPDATE notifications SET read=1 WHERE user_id=?",(session["uid"],))
    return jsonify(ok=True)
@app.patch("/api/preferences")
@require()
def preferences():
    d=request.get_json(silent=True) or {}
    language=d.get("language")
    if language not in ("en","te","hi"): return jsonify(error="Unsupported language"),400
    with connect() as c:
        c.execute("UPDATE users SET preferred_language=? WHERE id=?",(language,session["uid"]))
    return jsonify(language=language)
@app.get("/api/my-feedback")
@require("citizen")
def my_feedback():
    with connect() as c:
        rows=c.execute("SELECT f.outcome,f.note,f.created_at,co.public_id,co.title FROM feedback f JOIN complaints co ON co.id=f.complaint_id WHERE f.user_id=? ORDER BY f.id DESC",(session["uid"],)).fetchall()
    return jsonify(feedback=[dict(r) for r in rows])
@app.get("/uploads/<path:name>")
@require()
def media(name):
    u=user()
    safe_name=secure_filename(name)
    with connect() as c:
        row=c.execute("""SELECT co.user_id,owner.city AS owner_city,m.stage FROM media m
            JOIN complaints co ON co.id=m.complaint_id JOIN users owner ON owner.id=co.user_id
            WHERE m.filename=?""",(safe_name,)).fetchone()
        if not row: return jsonify(error="File not found"),404
        if u["role"]=="citizen" and row["user_id"]!=u["id"]:
            if row["stage"] not in ("before","after") or row["owner_city"].strip().lower()!=u["city"].strip().lower(): return jsonify(error="Forbidden"),403
    return send_from_directory(UPLOAD_DIR,safe_name)
@app.errorhandler(413)
def too_large(e): return jsonify(error="Upload too large (30 MB maximum)"),413
init_db()
if __name__=="__main__": app.run(host="127.0.0.1",port=int(os.getenv("PORT","5000")),debug=os.getenv("FLASK_DEBUG")=="1")
