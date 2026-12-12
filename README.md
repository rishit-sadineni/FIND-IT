# FINDIT — Campus Lost & Found + Directory

A runnable web-first MVP for a campus hackathon. It includes:
- College roll-number/password registration and login
- Separate Lost and Found feeds
- Photo upload for listings (JPG, PNG, WEBP; 5 MB max)
- Private verification questions on Found listings
- Claim submission and finder approval/rejection
- Private chat after approval
- Mark-as-returned workflow and +10 finder points
- Basic possible-match notifications based on matching words
- E Block CSE indoor floor-plan navigation recreated from the supplied hand sketch
- Clickable room tiles, destination search, highlighted corridor route, text directions and a 3D-style tilted view
- Six dark-filled classroom markers interpreted as CSE classrooms, plus labs, staff room, conference room, seminar hall, washrooms, lifts, canteen and entrance
- Twenty photo-backed showcase listings: 10 Lost and 10 Found

## Requirements
- Node.js 18 or newer
- npm

## Run locally
1. Extract the ZIP.
2. Open a terminal in the extracted `FINDIT_Campus_Website` folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the server:
   ```bash
   npm start
   ```
5. Open http://localhost:3000

Create an account from the "Create account" tab. You can use a test roll number and email while evaluating locally.

## Important before real deployment
This is a hackathon MVP, not a production-ready campus service.
- Replace the sample campus directory in `server.js` with verified room, faculty and building data.
- Configure a strong `JWT_SECRET` using environment variables. Never deploy with the development fallback secret.
- Add college email-domain verification and/or Google OAuth credentials. Google sign-in is shown as a planned integration, not implemented in this MVP.
- Use a production database (MongoDB/PostgreSQL) instead of JSON files, plus cloud object storage for photos.
- Add admin moderation, audit logs, backups, CSRF/origin protections, stronger rate limits and deployment HTTPS.
- The current text matching is a simple keyword suggestion, not AI image recognition.
- Reputation points are awarded to the finder after the finder marks an approved claim as returned. A production system should require confirmation by both parties or an admin to prevent abuse.
- Use a real campus map and confirm directions with campus administration before students rely on them.

## Jury demo accounts
The server creates these demo accounts automatically on first start (only if they do not already exist):

| Role | Roll number | Password |
|---|---|---|
| Finder (has a pending claim to review) | `DEMO-FINDER` | `FinditDemo2026!` |
| Claimant (has submitted the pending claim) | `DEMO-OWNER` | `FinditDemo2026!` |

The seeded sample Lost and Found posts are clearly labelled as demo data. You can use these accounts for a live walkthrough, then create your own accounts to test new posts.

## VNR VJIET campus navigation
- The Campus directory now opens an interactive E Block CSE floor-plan view based on the student's uploaded hand sketch.
- Select a room or click a tile to highlight a route from the E Block entrance along the central corridor; text directions appear beside the plan.
- The 3D view is a perspective-style presentation of the schematic, not a surveyed 3D building model.
- Six dark filled squares in the hand sketch are represented as generic CSE classroom markers. No room numbers were invented.
- The “Official campus tour” link opens VNR VJIET's campus-life page.

## Demo flow
1. Register two accounts in separate browsers or use one browser and sign out between accounts.
2. Account A creates a Found post and adds one or two private verification questions.
3. Account B opens the Found feed, clicks Claim item and submits answers.
4. Account A opens Claims, reviews the answers and clicks Approve & connect.
5. Either account opens Chats and sends a message.
6. Account A marks the item returned to award points.
7. Search Campus directory for sample locations.

## Data storage
User records, items, claims and messages are stored in `data/*.json`. Uploaded photos are stored in `uploads/`. These are local development stores and should be backed up or replaced for deployment.


## Showcase sample listings
The application seeds 10 Found and 10 Lost demo listings with individual product-style item photos under `public/items/`. These are fictional demonstration posts, not reports of real missing property. Demo accounts and a pending laptop claim are also seeded for the jury walkthrough.


## Two-account verification demo
Both accounts are created automatically when the server starts for the first time:

| Role | Login roll number | Password | Internal user ID |
|---|---|---|---|
| Person who found the item | `DEMO-FINDER` | `FinditDemo2026!` | `demo-finder-001` |
| Person who lost the item | `DEMO-OWNER` | `FinditDemo2026!` | `demo-owner-002` |

The Found demo listing **Black laptop** has these private verification questions:
1. Where is the small scratch? Answer: `Near the left hinge`
2. What sticker is on the underside? Answer: `Blue robotics sticker`

The lost-item account (`DEMO-OWNER`) signs in, opens Lost & Found, switches to Found, claims the Black laptop, and submits both answers. Then sign in as `DEMO-FINDER`, open Claims, review the submitted answers, and select **Approve & connect**. The chat becomes available after approval. The seeded demo claim is intentionally not pre-created, so the jury can see a fresh claim being submitted and processed.

For a second test, sign in as `DEMO-FINDER`, create a new Found listing, add your own security questions and answers, then sign in as `DEMO-OWNER` and claim it. The finder sees the answers and makes the approval decision manually; the app does not automatically judge whether a free-text answer is correct.

## E Block current-location navigation
The E Block floor plan now asks for both **I am at…** and **I want to go to…**. Choose your current room/staffroom, choose the destination, then press **Show route**. The highlighted route runs from the selected starting room to the destination through the central corridor. Staff rooms are shown on both sides of the corridor. Exact faculty cabin names and room numbers are intentionally not invented; add them when the verified faculty/cabin list is supplied.


## Current E Block navigation model
- The latest hand-drawn plan is used: six classrooms across the top row (E001-E006), six across the bottom row (E011-E016), a seminar/conference hall at E019, and the main entrance at E020.
- Four staffrooms occupy each central wing: E021-E024 on the right and E031-E034 on the left.
- The outer left and right ends contain six computer labs, E041-E046. Lifts, washrooms and staircases are also included.
- Open corridor lanes are drawn between the room rows, along both side passages, and through the central passage. Routes use those lanes and do not cross classroom/lab/staffroom rectangles.
- Floors 1-4 are shown as vertically stacked architectural layers. Floors 1, 2 and 4 show a seminar hall at E019; Floor 3 shows a conference room at E019.
- Current location and destination each have an independent room input and floor selector. Cross-floor routes go from the current room to a staircase, vertically between the floor layers, then from the destination-floor staircase to the destination.
- Room numbering and all floor variants are prototype assumptions based on the user's sketch; they must be checked against official VNR VJIET plans before real deployment.


## Latest UI adjustments
- Lost-items tab and Lost posting option have been removed from the Lost & Found interface; the feed now shows Found listings only.
- The navigation model shows only the selected floor when source and destination are on the same floor.
- When source and destination floors differ, only those two floors are shown, stacked together, with the inter-floor route connecting them.
- Updated the floor, wall, corridor and route palette to cool blue tones.


## CSE faculty directory and staffroom navigation
- Added `data/faculty.json` with 32 names listed on the official VNR VJIET CSE department page: https://www.vnrvjiet.ac.in/departments/cse
- Added authenticated `GET /api/faculty` endpoint, with optional `q` search.
- Faculty records are randomly assigned four at a time to staffrooms E021–E024 and E031–E034. Each staffroom therefore has four demo faculty records.
- The campus directory displays the faculty list, assigned cabin/staffroom, and a Navigate here action.
- Students can search a faculty name in the faculty quick-find field; selecting a name fills the destination and routes to that person's assigned staffroom.
- IMPORTANT: VNR's public directory does not provide E Block cabin assignments. The staffroom assignments and cabin numbers in this demo are fictional placeholders, randomly assigned for the prototype. Verify actual offices with the college before real-world use.


## Vercel deployment (MongoDB + Cloudinary)

This deployment uses MongoDB Atlas for users, items, claims, messages and faculty records, and Cloudinary for uploaded item photos. The JSON files in `data/` are used only to seed a new MongoDB database the first time it is started.

1. Run `npm install` locally after replacing the project files.
2. Keep your local `.env` file private; never commit it.
3. In Vercel Project Settings → Environment Variables, add `MONGODB_URI`, `JWT_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
4. Deploy the project. Do not add quotes around the values in Vercel.
5. Test registration/login, posting a lost/found item with a photo, claiming, and chat after deployment.

The local JSON files are retained as first-deployment seed data; runtime changes are stored in MongoDB. Photos uploaded through the app are stored in Cloudinary.
