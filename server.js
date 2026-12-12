const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { v4: uuid } = require("uuid");
const rateLimit = require("express-rate-limit");
const { MongoClient } = require("mongodb");
const cloudinary = require("cloudinary").v2;
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-only-change-this-secret-before-deployment";
if (process.env.VERCEL && !process.env.JWT_SECRET) throw new Error("JWT_SECRET must be configured in Vercel Environment Variables.");
const DATA = path.join(__dirname, "data");
const client = new MongoClient(process.env.MONGODB_URI || "", { serverSelectionTimeoutMS: 10000 });
let db;
let connectPromise;
function connectDB() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your environment variables.");
  if (!connectPromise) connectPromise = client.connect().then(() => { db = client.db(); return db; });
  return connectPromise;
}
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

async function read(name) {
  await connectDB();
  const docs = await db.collection(name).find({}).toArray();
  return docs.map(({ _id, ...record }) => record);
}
async function write(name, value) {
  await connectDB();
  const collection = db.collection(name);
  const records = Array.isArray(value) ? value : [];
  const operations = records.map(record => ({
    replaceOne: {
      filter: { _id: String(record.id) },
      replacement: { ...record, _id: String(record.id) },
      upsert: true
    }
  }));
  if (operations.length) await collection.bulkWrite(operations, { ordered: true });
}
async function seedInitialData() {
  await connectDB();
  for (const name of ["users", "items", "claims", "messages", "faculty"]) {
    const collection = db.collection(name);
    if (await collection.countDocuments() === 0) {
      const file = path.join(DATA, name + ".json");
      let records = [];
      try { records = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      if (records.length) await write(name, records);
    }
  }
}
function safeUser(u) {
  return { id: u.id, rollNo: u.rollNo, name: u.name, email: u.email, points: u.points || 0 };
}
function tokenFor(u) {
  return jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: "7d" });
}
async function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Please sign in first." });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = (await read("users")).find(x => x.id === payload.id);
    if (!user) return res.status(401).json({ error: "Account not found." });
    req.user = user;
    next();
  } catch { return res.status(401).json({ error: "Session expired. Please sign in again." }); }
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) return cb(new Error("Only JPG, PNG or WEBP images are allowed."));
    cb(null, true);
  }
});
function uploadToCloudinary(file) {
  if (!file) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder: "findit/items", public_id: uuid(), resource_type: "image" },
      (error, result) => error ? reject(error) : resolve(result.secure_url)
    ).end(file.buffer);
  });
}
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

app.post("/api/auth/register", loginLimiter, async (req, res) => {
  const { name, rollNo, email, password } = req.body;
  if (!name || !rollNo || !email || !password || password.length < 8)
    return res.status(400).json({ error: "Enter all fields. Password must be at least 8 characters." });
  const users = await read("users");
  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedRoll = String(rollNo).trim().toLowerCase();
  if (users.some(u => u.email === normalizedEmail || u.rollNo.toLowerCase() === normalizedRoll))
    return res.status(409).json({ error: "An account with that email or roll number already exists." });
  const user = {
    id: uuid(), name: String(name).trim(), rollNo: String(rollNo).trim(),
    email: normalizedEmail, passwordHash: await bcrypt.hash(password, 12),
    points: 0, createdAt: new Date().toISOString()
  };
  users.push(user); await write("users", users);
  res.json({ token: tokenFor(user), user: safeUser(user) });
});
app.post("/api/auth/login", loginLimiter, async (req, res) => {
  const { rollNo, password } = req.body;
  const user = (await read("users")).find(u => u.rollNo.toLowerCase() === String(rollNo || "").trim().toLowerCase());
  if (!user || !(await bcrypt.compare(password || "", user.passwordHash)))
    return res.status(401).json({ error: "Incorrect roll number or password." });
  res.json({ token: tokenFor(user), user: safeUser(user) });
});
app.get("/api/me", auth, (req, res) => res.json({ user: safeUser(req.user) }));

app.get("/api/items", auth, async (req, res) => {
  const { status, q } = req.query;
  let items = (await read("items")).filter(i => !status || i.status === status);
  if (q) {
    const needle = String(q).toLowerCase();
    items = items.filter(i => `${i.title} ${i.description} ${i.location || ""}`.toLowerCase().includes(needle));
  }
  items.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
  // Never send the private answer or verification questions in public item listings.
  res.json(items.map(({ securityQuestions, ...item }) => item));
});
app.post("/api/items", auth, upload.single("photo"), async (req, res) => {
  const { type, title, category, description, location, questions } = req.body;
  if (!["lost", "found"].includes(type) || !title || !description)
    return res.status(400).json({ error: "Choose Lost or Found and enter a title and description." });
  let parsed = [];
  if (type === "found") {
    try { parsed = JSON.parse(questions || "[]"); } catch {}
    parsed = parsed.filter(q => q.question && q.answer).slice(0, 3);
    if (parsed.length < 1) return res.status(400).json({ error: "Add at least one private verification question and answer for a found item." });
  }
  const photo = await uploadToCloudinary(req.file);
  const items = await read("items");
  const item = {
    id: uuid(), type, title: String(title).trim(), category: category || "Other",
    description: String(description).trim(), location: location || "",
    photo,
    ownerId: req.user.id, ownerName: req.user.name, ownerRollNo: req.user.rollNo,
    status: "open", securityQuestions: parsed, createdAt: new Date().toISOString(),
    returnedAt: null, returnedTo: null
  };
  items.push(item); await write("items", items);
  // In-app match notifications are derived at read time; this response confirms the post.
  res.status(201).json({ item: { ...item, securityQuestions: undefined } });
});


app.get("/api/items/:id/claim-form", auth, async (req, res) => {
  const item = (await read("items")).find(i => i.id === req.params.id && i.type === "found" && i.status === "open");
  if (!item || item.ownerId === req.user.id) return res.status(404).json({ error: "Listing not available." });
  res.json({ questions: (item.securityQuestions || []).map(q => q.question) });
});

app.post("/api/items/:id/claim", auth, async (req, res) => {
  const items = await read("items");
  const item = items.find(i => i.id === req.params.id && i.type === "found");
  if (!item || item.status !== "open") return res.status(404).json({ error: "This found listing is no longer available." });
  if (item.ownerId === req.user.id) return res.status(400).json({ error: "You cannot claim your own listing." });
  const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  const questions = item.securityQuestions || [];
  if (answers.length !== questions.length || answers.some(a => !String(a).trim()))
    return res.status(400).json({ error: "Please answer every verification question." });
  const claims = await read("claims");
  if (claims.some(c => c.itemId === item.id && c.claimantId === req.user.id && c.status === "pending"))
    return res.status(409).json({ error: "You already have a pending claim for this item." });
  const claim = {
    id: uuid(), itemId: item.id, itemTitle: item.title, finderId: item.ownerId,
    finderName: item.ownerName, claimantId: req.user.id, claimantName: req.user.name,
    answers: answers.map(String), status: "pending", createdAt: new Date().toISOString()
  };
  claims.push(claim); await write("claims", claims);
  res.status(201).json({ message: "Your answers were sent to the finder for review." });
});
app.get("/api/claims", auth, async (req, res) => {
  const claims = (await read("claims")).filter(c => c.finderId === req.user.id || c.claimantId === req.user.id);
  const items = await read("items");
  res.json(claims.map(c => ({
    ...c,
    questions: (items.find(i => i.id === c.itemId)?.securityQuestions || []).map(q => q.question),
    isFinder: c.finderId === req.user.id
  })).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)));
});
app.post("/api/claims/:id/review", auth, async (req, res) => {
  const claims = await read("claims");
  const claim = claims.find(c => c.id === req.params.id);
  if (!claim || claim.finderId !== req.user.id) return res.status(404).json({ error: "Claim not found." });
  if (claim.status !== "pending") return res.status(400).json({ error: "This claim has already been reviewed." });
  const decision = req.body.decision;
  if (!["approved", "rejected"].includes(decision)) return res.status(400).json({ error: "Invalid decision." });
  claim.status = decision; claim.reviewedAt = new Date().toISOString();
  await write("claims", claims);
  res.json({ message: decision === "approved" ? "Claim approved. The two users can now chat." : "Claim rejected." });
});
app.get("/api/chats", auth, async (req, res) => {
  const approved = (await read("claims")).filter(c => c.status === "approved" && (c.finderId === req.user.id || c.claimantId === req.user.id));
  const messages = await read("messages");
  res.json(approved.map(c => ({
    claimId: c.id, itemId: c.itemId, itemTitle: c.itemTitle,
    otherName: c.finderId === req.user.id ? c.claimantName : c.finderName,
    messages: messages.filter(m => m.claimId === c.id)
  })));
});
app.post("/api/chats/:claimId/messages", auth, async (req, res) => {
  const claim = (await read("claims")).find(c => c.id === req.params.claimId && c.status === "approved" && (c.finderId === req.user.id || c.claimantId === req.user.id));
  if (!claim) return res.status(403).json({ error: "Chat is available only after the finder approves the claim." });
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 1000) return res.status(400).json({ error: "Message must be between 1 and 1000 characters." });
  const messages = await read("messages");
  const msg = { id: uuid(), claimId: claim.id, senderId: req.user.id, senderName: req.user.name, body, createdAt: new Date().toISOString() };
  messages.push(msg); await write("messages", messages); res.status(201).json(msg);
});
app.post("/api/items/:id/returned", auth, async (req, res) => {
  const items = await read("items");
  const item = items.find(i => i.id === req.params.id);
  if (!item || item.ownerId !== req.user.id || item.type !== "found") return res.status(404).json({ error: "Found listing not found." });
  const claim = (await read("claims")).find(c => c.itemId === item.id && c.status === "approved");
  if (!claim) return res.status(400).json({ error: "Approve an ownership claim before marking this item returned." });
  item.status = "returned"; item.returnedAt = new Date().toISOString(); item.returnedTo = claim.claimantName;
  await write("items", items);
  const users = await read("users");
  const finder = users.find(u => u.id === item.ownerId);
  if (finder) finder.points = (finder.points || 0) + 10;
  await write("users", users);
  res.json({ message: "Return confirmed. 10 community points awarded to the finder." });
});

app.get("/api/notifications", auth, async (req, res) => {
  const myLost = (await read("items")).filter(i => i.type === "lost" && i.ownerId === req.user.id && i.status === "open");
  const found = (await read("items")).filter(i => i.type === "found" && i.status === "open" && i.ownerId !== req.user.id);
  const matches = [];
  for (const lost of myLost) {
    const terms = lost.title.toLowerCase().split(/\W+/).filter(t => t.length > 2);
    for (const f of found) {
      const hay = (f.title + " " + f.description + " " + f.category).toLowerCase();
      const score = terms.filter(t => hay.includes(t)).length;
      if (score > 0) matches.push({ id: f.id, title: f.title, location: f.location, score, message: `Possible match for “${lost.title}”` });
    }
  }
  res.json(matches.sort((a,b) => b.score-a.score).slice(0,10));
});

const campus = [
  {
    id:"main-campus", name:"VNR VJIET Main Campus", type:"Campus",
    block:"Vignana Jyothi Nagar, Bachupally", floor:"Campus-wide", room:"—",
    landmark:"Main campus, Bachupally, Hyderabad",
    directions:"You are viewing the main VNR VJIET campus. For the exact building entrance, follow campus signboards or ask the security/reception desk. Indoor turn-by-turn directions are not available until an approved floor plan is added.",
    mapUrl:"https://www.google.com/maps/dir/?api=1&destination=17.53991%2C78.38597"
  },
  {
    id:"library", name:"Central Library", type:"Facility",
    block:"Inside VNR VJIET campus", floor:"To be confirmed", room:"To be confirmed",
    landmark:"Campus facility listed on the official VNR VJIET campus page",
    directions:"The Central Library is a campus facility. Follow the library signboards or ask the campus reception/security desk for the current entrance and floor."
  },
  {
    id:"sports-complex", name:"Sports Complex", type:"Sports",
    block:"Inside VNR VJIET campus", floor:"Campus grounds", room:"—",
    landmark:"Sports facility listed on the official VNR VJIET campus page",
    directions:"Follow the Sports Complex signboards from the main campus entrance. Ask campus security for the shortest walking route."
  },
  {
    id:"boys-hostel", name:"Vignana Jyothi Boys Hostel", type:"Hostel",
    block:"Inside VNR VJIET campus", floor:"—", room:"—",
    landmark:"Hostel location listed on the official VNR VJIET campus page",
    directions:"The boys hostel is inside the VNR VJIET campus. Ask the security desk for the visitor route and access instructions."
  },
  {
    id:"girls-hostel", name:"Vignana Jyothi Girls Hostel", type:"Hostel",
    block:"Inside VNR VJIET campus", floor:"—", room:"—",
    landmark:"Hostel location listed on the official VNR VJIET campus page",
    directions:"The girls hostel is inside the VNR VJIET campus. Ask the security desk for the visitor route and access instructions."
  },
  {
    id:"food-courts", name:"Food Courts & Canteens", type:"Food",
    block:"Inside VNR VJIET campus", floor:"Campus grounds", room:"—",
    landmark:"Food courts listed on the official VNR VJIET campus page",
    directions:"Use the campus food-court signboards or ask a nearby staff member for the nearest serving area."
  },
  {
    id:"wifi-campus", name:"Campus Wi-Fi Areas", type:"Facility",
    block:"Across the campus", floor:"—", room:"—",
    landmark:"Campus-wide facility listed by VNR VJIET",
    directions:"Wi-Fi is available across campus. For connection credentials or support, contact the campus IT/help desk."
  }
];

app.get("/api/faculty", auth, async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const faculty = await read("faculty");
  res.json(faculty.filter(f => !q || `${f.name} ${f.department} ${f.staffroom} ${f.cabinNumber}`.toLowerCase().includes(q)));
});

app.get("/api/campus", auth, (req, res) => {
  const q = String(req.query.q || "").toLowerCase();
  res.json(campus.filter(x => !q || `${x.name} ${x.type} ${x.block} ${x.room} ${x.landmark}`.toLowerCase().includes(q)));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message || "Something went wrong." });
});

async function seedDemoData() {
  const users = await read("users");
  const demoPassword = "FinditDemo2026!";
  const demoAccounts = [
    { id:"demo-finder-001", name:"Maya Rao", rollNo:"DEMO-FINDER", email:"maya.demo@findit.local", points:20 },
    { id:"demo-owner-002", name:"Arjun Reddy", rollNo:"DEMO-OWNER", email:"arjun.demo@findit.local", points:0 }
  ];
  for (const account of demoAccounts) {
    if (!users.some(u => u.id === account.id)) {
      users.push({ ...account, passwordHash: await bcrypt.hash(demoPassword, 10), createdAt:new Date().toISOString() });
    }
  }
  await write("users", users);


  const items = await read("items");
  const created = new Date();
  const finder = demoAccounts[0], owner = demoAccounts[1];
  // Remove the older fourth sample post so the seeded showcase remains exactly 10 + 10.
  const obsoleteIndex = items.findIndex(item => item.id === "demo-lost-idcard");
  if (obsoleteIndex >= 0) items.splice(obsoleteIndex, 1);
  const demoItems = [
    ["demo-found-laptop","found","Black laptop","Electronics","Black laptop found after a lecture. Owner should identify a private mark.","E Block — classroom corridor","laptop",[["Where is the small scratch?","Near the left hinge"],["What sticker is on the underside?","Blue robotics sticker"]]],
    ["demo-found-earbuds","found","Wireless earbuds case","Electronics","Wireless earbuds case picked up near the seating area.","E Block — common area","earbuds",[["What is the case colour?","Matte black"]]],
    ["demo-found-bottle","found","Blue stainless-steel bottle","Accessories","Blue reusable bottle found after a club meeting.","Near the library","water-bottle",[["What initials are on the bottom?","AR initials"]]],
    ["demo-found-id","found","College ID card in clear sleeve","Other","An ID card in a transparent sleeve. Claimant must verify details privately.","E Block — entrance","college-id",[["What colour is the lanyard?","Blue"]]],
    ["demo-found-keys","found","Set of keys with dark keychain","Other","A small set of keys found near the corridor.","E Block — central corridor","keys",[["Describe the keychain.","Rectangular dark keychain"]]],
    ["demo-found-backpack","found","Black college backpack","Accessories","Black backpack found near a classroom block.","E Block — classroom side","backpack",[["What is attached to the zip?","Small metal tag"]]],
    ["demo-found-hoodie","found","Navy blue hoodie","Clothing","Navy hoodie left behind after the afternoon session.","E Block — seminar hall side","hoodie",[["What is printed inside the neck label?","Initials on the label"]]],
    ["demo-found-glasses","found","Transparent frame glasses","Accessories","Pair of transparent-frame glasses found on a desk.","E Block — Lab 2","glasses",[["Describe the case or mark.","Small scratch on right arm"]]],
    ["demo-found-usb","found","Black and red USB drive","Electronics","USB drive found near a lab workstation.","E Block — Lab 1","usb-drive",[["What colour is the slider?","Red"]]],
    ["demo-found-watch","found","Black wristwatch","Accessories","Black wristwatch found near the stairs.","E Block — staircase","wristwatch",[["Describe the strap.","Black strap"]]],

    ["demo-lost-calculator","lost","Casio scientific calculator","Electronics","Lost a black scientific calculator with a small name label on the back.","E Block — between Lab 1 and corridor","calculator",[]],
    ["demo-lost-phone","lost","Black smartphone","Electronics","Lost a black smartphone. Please contact through FINDIT; owner will verify it privately.","E Block — central corridor","smartphone",[]],
    ["demo-lost-notebook","lost","Brown spiral notebook","Books","Brown spiral notebook with class notes inside.","E Block — classroom corridor","notebook",[]],
    ["demo-lost-earphones","lost","Wired earphones","Electronics","Black wired earphones with a 3.5 mm connector.","E Block — Lab 3","wired-earphones",[]],
    ["demo-lost-powerbank","lost","Black power bank","Electronics","Black power bank, compact size. Owner can identify its capacity and marks.","E Block — seminar hall","power-bank",[]],
    ["demo-lost-umbrella","lost","Foldable black umbrella","Accessories","Foldable black umbrella with a curved handle.","E Block — entrance","umbrella",[]],
    ["demo-lost-pouch","lost","Grey pencil pouch","Stationery","Grey zip pencil pouch containing stationery.","E Block — classroom 3","pencil-pouch",[]],
    ["demo-lost-cap","lost","Navy blue cap","Clothing","Navy cap misplaced after class.","E Block — boys washroom side","cap",[]],
    ["demo-lost-wallet","lost","Brown wallet","Accessories","Brown wallet. Do not post card or ID numbers publicly; owner will verify contents privately.","E Block — canteen side","wallet",[]],
    ["demo-lost-racket","lost","Badminton racket","Sports","Badminton racket with a dark grip, last seen after practice.","Sports area / E Block entrance","badminton-racket",[]]
  ];
  for (let index=0; index<demoItems.length; index++) {
    const [id,type,title,category,description,location,photoKey,questions]=demoItems[index];
    const isFound = type === "found";
    const account = isFound ? finder : owner;
    const seededItem = {
      id,type,title,category,description,location,
      photo:`/items/${photoKey}.webp`,
      ownerId:account.id,ownerName:account.name,ownerRollNo:account.rollNo,
      status:"open",
      securityQuestions:questions.map(([question,answer])=>({question,answer})),
      createdAt:new Date(created.getTime()-(index+1)*1000*60*17).toISOString(),
      returnedAt:null,returnedTo:null
    };
    const existingIndex = items.findIndex(item => item.id === id);
    if (existingIndex >= 0) items[existingIndex] = seededItem;
    else items.push(seededItem);
  }
  await write("items",items);

  const claims = (await read("claims")).filter(c => c.id !== "demo-claim-pending");
  await write("claims", claims);
}

const startup = seedInitialData().then(() => seedDemoData());
if (process.env.VERCEL) {
  module.exports = async (req, res) => {
    await startup;
    return app(req, res);
  };
} else {
  startup.then(() => app.listen(PORT, () => console.log(`FINDIT running at http://localhost:${PORT}`)))
    .catch(err => { console.error("FINDIT startup failed:", err); process.exit(1); });
}
