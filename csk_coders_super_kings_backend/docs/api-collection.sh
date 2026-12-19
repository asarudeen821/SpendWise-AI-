#!/usr/bin/env bash
# =============================================================================
# SpendWise API: curl collection
#
#   Run it top to bottom:   bash docs/api-collection.sh
#   Or copy single commands out of it (set BASE / TOKEN / ACME first, see section 1).
#
# Needs: bash (Git Bash on Windows is fine), curl, node. Seed data first: npm run db:seed
# Writes a little data (a demo vendor and app, one approved saving, one support ticket).
# Safe to run repeatedly (support tickets are limited to 5 per user per hour).
#
#   BASE=http://localhost:4000/api bash docs/api-collection.sh      # another server
# =============================================================================

BASE="${BASE:-http://localhost:4000/api}"
PW='Demo@1234'
J='Content-Type: application/json'
RUN="$(date +%s)"

# pretty-print JSON from stdin / pull one value out of JSON on stdin
pp()   { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.stringify(JSON.parse(s),null,2))}catch{console.log(s)}})"; }
jget() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const v=($1)(JSON.parse(s));console.log(v??'')}catch{console.log('')}})"; }
h()    { printf '\n\033[1m### %s\033[0m\n' "$*"; }
login() { curl -s -X POST "$BASE/auth/login" -H "$J" -d "{\"email\":\"$1\",\"password\":\"$PW\"}"; }

# -----------------------------------------------------------------------------
h "0. Health (no auth)"
curl -s "$BASE/health" | pp

# -----------------------------------------------------------------------------
h "1. Sign in. Returns an access token (15 min) + memberships; the refresh token is an httpOnly cookie"
LOGIN=$(curl -s -X POST "$BASE/auth/login" -H "$J" \
  -d '{"email":"dev@consultant.app","password":"Demo@1234","remember":true}')
echo "$LOGIN" | pp
TOKEN=$(echo "$LOGIN" | jget 'j=>j.accessToken')
ACME=$(echo "$LOGIN"  | jget "j=>j.memberships.find(m=>m.slug==='acme').merchantId")
NOVA=$(echo "$LOGIN"  | jget "j=>j.memberships.find(m=>m.slug==='nova').merchantId")
AUTH="Authorization: Bearer $TOKEN"
TENANT="X-Merchant-Id: $ACME"      # every company-specific call needs BOTH headers
echo "ACME=$ACME  NOVA=$NOVA"

h "1b. Who am I"
curl -s "$BASE/auth/me" -H "$AUTH" | pp

# -----------------------------------------------------------------------------
h "2. Overview (dashboard numbers for the company in X-Merchant-Id)"
curl -s "$BASE/overview" -H "$AUTH" -H "$TENANT" | pp
h "2b. Same endpoint, the other company (Nova)"
curl -s "$BASE/overview" -H "$AUTH" -H "X-Merchant-Id: $NOVA" | pp

# -----------------------------------------------------------------------------
h "3. Vendors: create / list / get / update"
VENDOR=$(curl -s -X POST "$BASE/vendors" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"name\":\"Demo Vendor $RUN\",\"category\":\"Collaboration\",\"contactEmail\":\"billing@demo.example\"}")
echo "$VENDOR" | pp
VID=$(echo "$VENDOR" | jget 'j=>j.id')

echo "--- list (newest first; ?limit=1..100, ?cursor=<nextCursor> for the next page)"
curl -s "$BASE/vendors?limit=3" -H "$AUTH" -H "$TENANT" | pp
echo "--- get one"
curl -s "$BASE/vendors/$VID" -H "$AUTH" -H "$TENANT" | pp
echo "--- update"
curl -s -X PATCH "$BASE/vendors/$VID" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"category":"Security"}' | pp

# -----------------------------------------------------------------------------
h "4. Apps: create / list with filters / get / update"
MEERA=$(login meera@acme.example)
MEERA_TOKEN=$(echo "$MEERA" | jget 'j=>j.accessToken')
MEERA_ID=$(echo "$MEERA" | jget 'j=>j.user.id')

APP=$(curl -s -X POST "$BASE/apps" -H "$AUTH" -H "$TENANT" -H "$J" -d "{
  \"name\":\"Demo App $RUN\", \"category\":\"Chat\", \"vendorId\":\"$VID\", \"ownerUserId\":\"$MEERA_ID\",
  \"annualCost\":386000, \"seatsPurchased\":100, \"seatsUsed\":82, \"renewalDate\":\"2027-03-01\"}")
echo "$APP" | pp
AID=$(echo "$APP" | jget 'j=>j.id')

echo "--- list: filters ?status=ACTIVE|TRIAL|RETIRED  ?vendorId=<uuid>  ?q=<name part>"
curl -s "$BASE/apps?status=ACTIVE&q=demo&limit=5" -H "$AUTH" -H "$TENANT" | pp
echo "--- get one"
curl -s "$BASE/apps/$AID" -H "$AUTH" -H "$TENANT" | pp
echo "--- update (admin: anything)"
curl -s -X PATCH "$BASE/apps/$AID" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"annualCost":420000,"seatsPurchased":120}' | pp
echo "--- update as Meera (APP_OWNER of this app: only usage / category / renewal date)"
curl -s -X PATCH "$BASE/apps/$AID" -H "Authorization: Bearer $MEERA_TOKEN" -H "$TENANT" -H "$J" -d '{"seatsUsed":90}' | pp
echo "--- ...and what she may NOT do (403)"
curl -s -X PATCH "$BASE/apps/$AID" -H "Authorization: Bearer $MEERA_TOKEN" -H "$TENANT" -H "$J" -d '{"annualCost":1}' | pp

# -----------------------------------------------------------------------------
h "5. Savings: list / summary / get / approve / reject / implement"
KAVYA_TOKEN=$(login kavya@acme.example | jget 'j=>j.accessToken')   # FINANCE: approves / rejects
PRIYA_TOKEN=$(login priya@acme.example | jget 'j=>j.accessToken')   # PROCUREMENT: implements

echo "--- list open savings (?status=OPEN|APPROVED|REJECTED|IMPLEMENTED  ?type=  ?appId=)"
OPEN=$(curl -s "$BASE/savings?status=OPEN&limit=2" -H "$AUTH" -H "$TENANT")
echo "$OPEN" | pp
S1=$(echo "$OPEN" | jget 'j=>j.items[0].id')
S2=$(echo "$OPEN" | jget 'j=>j.items[1].id')

echo "--- summary (totals by status; 'found' = everything not rejected)"
curl -s "$BASE/savings/summary" -H "$AUTH" -H "$TENANT" | pp
echo "--- get one"
curl -s "$BASE/savings/$S1" -H "$AUTH" -H "$TENANT" | pp

echo "--- Priya (PROCUREMENT) cannot approve -> 403"
curl -s -X POST "$BASE/savings/$S1/approve" -H "Authorization: Bearer $PRIYA_TOKEN" -H "$TENANT" -H "$J" -d '{}' | pp
echo "--- Kavya (FINANCE) approves (note optional); audited, app owner + procurement notified"
curl -s -X POST "$BASE/savings/$S1/approve" -H "Authorization: Bearer $KAVYA_TOKEN" -H "$TENANT" -H "$J" -d '{"note":"Looks right"}' | pp
echo "--- approving again -> 422 INVALID_TRANSITION"
curl -s -X POST "$BASE/savings/$S1/approve" -H "Authorization: Bearer $KAVYA_TOKEN" -H "$TENANT" -H "$J" -d '{}' | pp
echo "--- Priya marks it implemented (only APPROVED savings)"
curl -s -X POST "$BASE/savings/$S1/implement" -H "Authorization: Bearer $PRIYA_TOKEN" -H "$TENANT" -H "$J" -d '{"note":"Seats cancelled"}' | pp
echo "--- reject another one (a reason is required)"
curl -s -X POST "$BASE/savings/$S2/reject" -H "Authorization: Bearer $KAVYA_TOKEN" -H "$TENANT" -H "$J" -d '{"note":"Team still needs those seats"}' | pp

# -----------------------------------------------------------------------------
h "5b. Sidebar badge counts"
curl -s "$BASE/nav/counts" -H "$AUTH" -H "$TENANT" | pp

h "5b2. Search (the Ctrl K palette): apps, vendors, people, contracts, up to 8 each"
curl -s "$BASE/search?q=zoom" -H "$AUTH" -H "$TENANT" | pp
echo "--- people match on an email alias too"
curl -s "$BASE/search?q=old." -H "$AUTH" -H "$TENANT" | pp
echo "--- 1 character -> 400 VALIDATION_ERROR"
curl -s "$BASE/search?q=z" -H "$AUTH" -H "$TENANT" | pp

h "5c. Ask SpendWise (text/event-stream: start -> text... -> final, or error)"
echo "--- Gemini answers if GEMINI_API_KEY is set, else Groq (GROQ_API_KEY), else the keyword fallback"
ASK=$(curl -s -N -X POST "$BASE/assistant/ask" -H "$AUTH" -H "$TENANT" -H "$J" -H 'Accept: text/event-stream' \
  -d '{"question":"Are we paying for licences nobody uses?"}')
echo "$ASK"
CONV=$(echo "$ASK" | grep -A1 '^event: start' | sed -n 's/^data: //p' | jget 'j=>j.conversationId')
MSG=$(echo "$ASK"  | grep -A1 '^event: start' | sed -n 's/^data: //p' | jget 'j=>j.messageId')
echo "--- a follow-up in the same conversation"
curl -s -N -X POST "$BASE/assistant/ask" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"conversationId\":\"$CONV\",\"question\":\"What is renewing in the next 60 days?\"}"
echo "--- asking about the other company from Acme: it only sees Acme"
curl -s -N -X POST "$BASE/assistant/ask" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"question":"How much does Nova Retail spend?"}'
echo "--- my conversations (only mine, in this company; ?limit ?cursor)"
curl -s "$BASE/assistant/conversations?limit=5" -H "$AUTH" -H "$TENANT" | pp
echo "--- one conversation with its messages"
curl -s "$BASE/assistant/conversations/$CONV" -H "$AUTH" -H "$TENANT" | pp
echo "--- feedback on the answer (true | false | null to undo) -> 204"
curl -s -o /dev/null -w "feedback -> HTTP %{http_code}\n" -X POST "$BASE/assistant/feedback" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"messageId\":\"$MSG\",\"helpful\":true}"
echo "--- 400: question over 500 characters"
curl -s -X POST "$BASE/assistant/ask" -H "$AUTH" -H "$TENANT" -H "$J" -d "{\"question\":\"$(printf 'x%.0s' $(seq 1 501))\"}" | pp

h "5d. Applications (every app people use, incl. shadow IT)"
echo "--- list + KPIs + chip counts (?status=APPROVED|NOT_APPROVED|UNDER_REVIEW|BLOCKED ?foundBy=SSO|CARD|PROCUREMENT|BROWSER ?q ?limit ?cursor)"
APPS=$(curl -s "$BASE/applications?status=NOT_APPROVED" -H "$AUTH" -H "$TENANT")
echo "$APPS" | jget 'j=>JSON.stringify({total:j.total,kpis:j.kpis,counts:j.counts},null,2)'
NOTION=$(echo "$APPS" | jget "j=>j.items.find(i=>i.name==='Notion').id")
CANVA=$(echo "$APPS"  | jget "j=>j.items.find(i=>i.name==='Canva Pro').id")
CANVA_ALT=$(echo "$APPS" | jget "j=>j.items.find(i=>i.name==='Canva Pro').alternative.id")
echo "--- owners and approved alternatives (for the pickers)"
OPTS=$(curl -s "$BASE/applications/options" -H "$AUTH" -H "$TENANT")
PRIYA=$(echo "$OPTS" | jget "j=>j.owners.find(o=>o.name.startsWith('Priya')).id")
echo "$OPTS" | jget 'j=>JSON.stringify({owners:j.owners,alternatives:j.alternatives.length})'
echo "--- approve Notion with Priya as owner: creates a subscription (sidebar Subscriptions 86 -> 87)"
curl -s -X POST "$BASE/applications/$NOTION/approve" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"ownerUserId\":\"$PRIYA\",\"plan\":\"Team\",\"seats\":40}" | pp
curl -s "$BASE/nav/counts" -H "$AUTH" -H "$TENANT" | jget 'j=>"subscriptions="+j.subscriptions+" applications="+j.applications'
echo "--- undo it (the same person, within 10 minutes)"
curl -s -X POST "$BASE/applications/$NOTION/undo" -H "$AUTH" -H "$TENANT" | jget 'j=>j.application.status'
echo "--- move Canva Pro people to Adobe: blocks it, emails its users, adds a CONSOLIDATE savings idea"
curl -s -X POST "$BASE/applications/$CANVA/flag" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"action\":\"REPLACE\",\"alternativeAppId\":\"$CANVA_ALT\"}" | pp
curl -s -X POST "$BASE/applications/$CANVA/undo" -H "$AUTH" -H "$TENANT" | jget 'j=>"undone: "+j.application.status'
echo "--- 400: REPLACE without an alternative"
curl -s -X POST "$BASE/applications/$CANVA/flag" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"action":"REPLACE"}' | pp
echo "--- send card / sign-in lines (OWNER, ADMIN): a card payment to Zapier shows up as NOT_APPROVED"
curl -s -X POST "$BASE/applications/discoveries" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"events\":[{\"source\":\"CARD\",\"name\":\"ZAPIER.COM*$RUN\",\"amount\":1800,\"occurredAt\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"ref\":\"demo-$RUN\"}]}" | pp

h "5e. Usage analytics (seats in use over time, by team and by app; every role can read)"
echo "--- KPIs: people using software this month, seats in use vs target, apps under 50% use, apps per person"
curl -s "$BASE/usage/summary" -H "$AUTH" -H "$TENANT" | pp
echo "--- trend (?period=30d|90d|6m|12m, default 6m; daily for 30/90 days, monthly otherwise). The last point = Licences used %"
curl -s "$BASE/usage/trend?period=6m" -H "$AUTH" -H "$TENANT" \
  | jget 'j=>JSON.stringify({caption:j.caption,target:j.target,points:j.points.map(p=>p.label+" "+p.seatsUsedPct+"%")})'
curl -s "$BASE/licences/pool" -H "$AUTH" -H "$TENANT" | jget 'j=>"licences used: "+j.kpis.usedPercent+"%"'
echo "--- by team (clicking a team on the screen adds ?dept=<id> to every call)"
TEAMS=$(curl -s "$BASE/usage/by-team" -H "$AUTH" -H "$TENANT")
echo "$TEAMS" | jget 'j=>j.items.map(t=>t.team+" · "+t.people+" people · "+t.yearlyCost.formatted+"  "+t.usedPct+"%").join("\n")'
DEPT=$(echo "$TEAMS" | jget 'j=>j.items[0].departmentId')
echo "--- most and least used apps (?order=desc|asc ?limit=1..20); each least used app carries its savings idea id"
curl -s "$BASE/usage/apps?order=desc&limit=4" -H "$AUTH" -H "$TENANT" | pp
curl -s "$BASE/usage/apps?order=asc&limit=4" -H "$AUTH" -H "$TENANT" | pp
echo "--- filters combine: one team and an app search"
curl -s "$BASE/usage/trend?period=90d&dept=$DEPT&app=zoom" -H "$AUTH" -H "$TENANT" \
  | jget 'j=>j.points.length+" daily points, last "+j.points.at(-1).seatsUsedPct+"%"'
echo "--- import usage (OWNER, ADMIN; up to 5,000 rows): matched by email and app name; repeats change nothing"
curl -s -X POST "$BASE/usage/events" -H "$AUTH" -H "$TENANT" -H "$J" \
  -d "{\"events\":[{\"email\":\"nobody@nowhere.example\",\"app\":\"Zoom Business\",\"day\":\"$(date -u +%Y-%m-%d)\"}]}" | pp
echo "--- 400: unknown period"
curl -s "$BASE/usage/trend?period=7d" -H "$AUTH" -H "$TENANT" | pp

h "5f. People (everyone in the company, their apps, last use and cost; every role can read)"
echo "--- list (?filter=unused|left_with_seats|moved|inactive30 ?search= ?limit=1..100 ?cursor=)"
curl -s "$BASE/people?limit=5" -H "$AUTH" -H "$TENANT" \
  | jget 'j=>JSON.stringify(j.header)+"\n"+JSON.stringify(j.counts)+"\n"+j.items.map(p=>p.name+" · "+p.team+" · "+p.appsCount+" apps · "+p.yearlyCost.formatted+"/yr · "+p.tag).join("\n")'
echo "--- leavers past the 7-day grace who still hold seats (the demo seed: 120 seats)"
curl -s "$BASE/people?filter=left_with_seats&limit=100" -H "$AUTH" -H "$TENANT" \
  | jget 'j=>j.total+" people, "+j.items.reduce((n,p)=>n+p.appsCount,0)+" seats on this page"'
echo "--- moved team in the last 90 days"
curl -s "$BASE/people?filter=moved&limit=3" -H "$AUTH" -H "$TENANT" | jget 'j=>j.total+" moved; "+j.items.map(p=>p.name).join(", ")'
KARAN=$(curl -s "$BASE/people?search=karan" -H "$AUTH" -H "$TENANT" | jget 'j=>j.items[0].id')
echo "--- one person: KPIs, banner, every app with last use, cost, usage and the suggested action"
PERSON=$(curl -s "$BASE/people/$KARAN" -H "$AUTH" -H "$TENANT")
echo "$PERSON" | jget 'j=>j.statusLabel+" | "+j.banner+"\n"+j.apps.map(a=>a.app+" · "+a.usage+" · "+a.action+" · "+a.cost.formatted).join("\n")'
SEATS=$(echo "$PERSON" | jget 'j=>JSON.stringify(j.freeable.subscriptionIds)')
echo "--- send their unused seats for approval (OWNER, ADMIN, FINANCE, PROCUREMENT; APP_OWNER for apps they own)"
SENT=$(curl -s -X POST "$BASE/recommendations/from-person/$KARAN" -H "$AUTH" -H "$TENANT" -H "$J" -d "{\"subscriptionIds\":$SEATS}")
echo "$SENT" | pp
APPROVALS=$(echo "$SENT" | jget 'j=>JSON.stringify((j.approvals||[]).map(a=>a.id))')
echo "--- undo (the same person, within 10 minutes, before anyone decides)"
curl -s -X POST "$BASE/recommendations/from-person/$KARAN/undo" -H "$AUTH" -H "$TENANT" -H "$J" -d "{\"approvalIds\":$APPROVALS}" | pp
echo "--- data checks: accounts seen in imports and sign-ins that match nobody (OWNER, ADMIN)"
curl -s "$BASE/people/unmatched?limit=5" -H "$AUTH" -H "$TENANT" | pp
echo "--- 400: unknown filter"
curl -s "$BASE/people?filter=everyone" -H "$AUTH" -H "$TENANT" | pp

h "5g. Renewals (notice dates, suggestions and decisions; every role can read)"
echo "--- list (?window=30|60|90|all, default 60 ?status=needs_decision|being_approved ?app= ?limit=1..100 ?cursor=)"
RENEWALS=$(curl -s "$BASE/renewals?window=90&limit=100" -H "$AUTH" -H "$TENANT")
echo "$RENEWALS" | jget 'j=>JSON.stringify(j.summary)+"\n"+j.groups.map(g=>g.label+": "+g.count).join(", ")+"\n"+j.items.map(i=>i.renewalDate+" · "+i.app+" · "+i.yearlyCost.formatted+" · "+(i.usePct??"-")+"% · notice "+i.noticeDate+" ("+i.daysToNotice+"d) · "+i.statusLabel+" · "+i.suggestion.label).join("\n")'
RID=$(echo "$RENEWALS" | jget 'j=>(j.items.find(i=>i.status==="NEEDS_DECISION")||{}).id||""')
echo "--- one notice date as a calendar file (text/calendar; 422 NOTICE_PASSED once the date has passed)"
curl -s "$BASE/renewals/$RID/ics" -H "$AUTH" -H "$TENANT" | head -12
echo "--- every notice date ahead in the window, in one file (the header's Add to my calendar)"
curl -s "$BASE/renewals/ics?window=90" -H "$AUTH" -H "$TENANT" | grep -c "BEGIN:VEVENT"
echo "--- decide: CANCEL makes a savings idea and sends it for approval (OWNER, ADMIN, FINANCE, PROCUREMENT; APP_OWNER for apps they own)"
curl -s -X POST "$BASE/renewals/$RID/decision" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"choice":"CANCEL","note":"Hardly used"}' \
  | jget 'j=>j.error?JSON.stringify(j.error):j.item.statusLabel+" · "+(j.approval?j.approval.ref:"")+" · saves "+(j.idea?j.idea.yearlySaving.formatted:"")'
echo "--- 409: a second decision for the same renewal"
curl -s -X POST "$BASE/renewals/$RID/decision" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"choice":"RENEW"}' | pp
echo "--- undo (the person who decided, within 10 minutes, before anyone acts on the approval)"
curl -s -X POST "$BASE/renewals/$RID/decision/undo" -H "$AUTH" -H "$TENANT" | jget 'j=>j.error?JSON.stringify(j.error):j.item.statusLabel'
echo "--- 400: unknown window"
curl -s "$BASE/renewals?window=45" -H "$AUTH" -H "$TENANT" | pp

# -----------------------------------------------------------------------------
h "6. Clean up the demo app + vendor (an app must be RETIRED before it can be deleted)"
curl -s -X DELETE "$BASE/apps/$AID" -H "$AUTH" -H "$TENANT" | pp                       # 422 APP_NOT_RETIRED
curl -s -X PATCH  "$BASE/apps/$AID" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"status":"RETIRED"}' > /dev/null
curl -s -o /dev/null -w "delete app    -> HTTP %{http_code}\n" -X DELETE "$BASE/apps/$AID"    -H "$AUTH" -H "$TENANT"
curl -s -o /dev/null -w "delete vendor -> HTTP %{http_code}\n" -X DELETE "$BASE/vendors/$VID" -H "$AUTH" -H "$TENANT"

# -----------------------------------------------------------------------------
h "7. Errors look like { error: { code, message, fields? } }"
echo "--- 401 no token";                curl -s "$BASE/vendors" -H "$TENANT" | pp
echo "--- 400 no X-Merchant-Id";        curl -s "$BASE/vendors" -H "$AUTH" | pp
echo "--- 400 validation (with fields)"; curl -s -X POST "$BASE/vendors" -H "$AUTH" -H "$TENANT" -H "$J" -d '{"name":"","contactEmail":"nope"}' | pp
echo "--- 403 wrong role (FINANCE creating a vendor)"
curl -s -X POST "$BASE/vendors" -H "Authorization: Bearer $KAVYA_TOKEN" -H "$TENANT" -H "$J" -d '{"name":"x"}' | pp
echo "--- 404 another company's id (row-level security)"
NOVA_APP=$(curl -s "$BASE/apps?limit=1" -H "$AUTH" -H "X-Merchant-Id: $NOVA" | jget 'j=>j.items[0].id')
curl -s "$BASE/apps/$NOVA_APP" -H "$AUTH" -H "$TENANT" | pp
echo "--- 401 wrong password";          curl -s -X POST "$BASE/auth/login" -H "$J" -d '{"email":"dev@consultant.app","password":"wrong"}' | pp

# -----------------------------------------------------------------------------
h "8. Platform admin (no company needed; only /api/platform/*)"
PLATFORM=$(login platform@spendwise.example | jget 'j=>j.accessToken')
echo "--- list companies"
curl -s "$BASE/platform/merchants?limit=10" -H "Authorization: Bearer $PLATFORM" | pp
echo "--- pause Nova: its members are locked out at once (403 COMPANY_PAUSED)..."
curl -s -X PATCH "$BASE/platform/merchants/$NOVA/paused" -H "Authorization: Bearer $PLATFORM" -H "$J" -d '{"paused":true}' | pp
curl -s "$BASE/overview" -H "$AUTH" -H "X-Merchant-Id: $NOVA" | pp
echo "--- ...and resume it"
curl -s -X PATCH "$BASE/platform/merchants/$NOVA/paused" -H "Authorization: Bearer $PLATFORM" -H "$J" -d '{"paused":false}' | pp

# -----------------------------------------------------------------------------
h "8b. Help articles (signed in; no company needed). Guides, FAQs and glossary from content/help/*.md"
echo "--- search title + body (?q=, ?type=guide|faq|glossary, ?limit=1..100, ?cursor=)"
curl -s "$BASE/help/articles?q=notice%20date" -H "$AUTH" | pp
echo "--- one article with its full markdown body"
curl -s "$BASE/help/articles/glossary-notice-date" -H "$AUTH" | pp

h "8c. Support ticket (multipart; 5 per user per hour, then 429). Emails support and the user"
echo "--- 400: message must be 10-2000 characters; topic one of BILLING DATA_SYNC SAVINGS ACCOUNT_ACCESS BUG OTHER"
curl -s -X POST "$BASE/support/tickets" -H "$AUTH" -F topic=BUG -F message=short | pp
echo "--- 201: the company comes from X-Merchant-Id (must be one of yours), never the body"
curl -s -X POST "$BASE/support/tickets" -H "$AUTH" -H "$TENANT" \
  -F topic=DATA_SYNC \
  -F "message=The Adobe seat count shows 120 but we have 110 ($RUN)" \
  -F 'browser={"viewport":"1440x900","timezone":"Asia/Kolkata","path":"/m/acme/overview"}' | pp
echo "    (add a screenshot with: -F screenshot=@shot.png  PNG or JPG, up to 5 MB)"

# -----------------------------------------------------------------------------
h "9. Refresh and logout (the refresh token is the httpOnly cookie 'sw_refresh')"
# curl won't resend a Secure cookie over plain http, so the cookie value is passed by hand
curl -s -i -X POST "$BASE/auth/login" -H "$J" -d "{\"email\":\"kavya@acme.example\",\"password\":\"$PW\",\"remember\":true}" > "${TMPDIR:-/tmp}/sw_login.txt"
COOKIE=$(grep -i '^set-cookie: sw_refresh=' "${TMPDIR:-/tmp}/sw_login.txt" | sed -E 's/^[^=]+=([^;]*);.*/\1/')
echo "cookie: ${COOKIE:0:12}...  ($(echo -n "$COOKIE" | wc -c) chars)"

echo "--- refresh: rotates the cookie and returns a new access token"
curl -s -i -X POST "$BASE/auth/refresh" -H "Cookie: sw_refresh=$COOKIE" > "${TMPDIR:-/tmp}/sw_refresh.txt"
grep -iE '^HTTP|^set-cookie' "${TMPDIR:-/tmp}/sw_refresh.txt" | sed -E 's/(sw_refresh=)[^;]*/\1<new token>/'
NEW_COOKIE=$(grep -i '^set-cookie: sw_refresh=' "${TMPDIR:-/tmp}/sw_refresh.txt" | sed -E 's/^[^=]+=([^;]*);.*/\1/')
echo "--- reusing the OLD cookie is treated as theft: 401 and ALL of that user's sessions are revoked"
curl -s -X POST "$BASE/auth/refresh" -H "Cookie: sw_refresh=$COOKIE" | pp

echo "--- logout (revokes the session, clears the cookie, 204)"
curl -s -i -X POST "$BASE/auth/login" -H "$J" -d "{\"email\":\"kavya@acme.example\",\"password\":\"$PW\"}" > "${TMPDIR:-/tmp}/sw_login2.txt"
COOKIE2=$(grep -i '^set-cookie: sw_refresh=' "${TMPDIR:-/tmp}/sw_login2.txt" | sed -E 's/^[^=]+=([^;]*);.*/\1/')
curl -s -o /dev/null -w "logout -> HTTP %{http_code}\n" -X POST "$BASE/auth/logout" -H "Cookie: sw_refresh=$COOKIE2"

# -----------------------------------------------------------------------------
h "10. Sign-up (e-mail): step 1 sends a 6-digit code (printed in the server console in dev)"
EMAIL="demo.$RUN@example.com"
SIGNUP=$(curl -s -X POST "$BASE/auth/signup" -H "$J" -d "{
  \"name\":\"Demo User\", \"email\":\"$EMAIL\", \"password\":\"Passw0rd9\",
  \"companyName\":\"Demo Co $RUN\", \"companySize\":\"51-200\", \"country\":\"IN\"}")
echo "$SIGNUP" | pp
SIGNUP_ID=$(echo "$SIGNUP" | jget 'j=>j.signupId')

echo "--- a wrong code -> 422 INVALID_CODE (5 wrong codes burn the sign-up; it expires after 10 minutes)"
curl -s -X POST "$BASE/auth/verify-email" -H "$J" -d "{\"signupId\":\"$SIGNUP_ID\",\"code\":\"000000\"}" | pp

if [ -n "$SIGNUP_CODE" ]; then
  echo "--- step 2: verify with the code -> creates the user, the company (OWNER) and signs in"
  curl -s -X POST "$BASE/auth/verify-email" -H "$J" -d "{\"signupId\":\"$SIGNUP_ID\",\"code\":\"$SIGNUP_CODE\"}" | pp
else
  echo "--- step 2 (not run): read the code from the server console, then:"
  echo "    SIGNUP_CODE=123456 SIGNUP_ID=$SIGNUP_ID"
  echo "    curl -s -X POST $BASE/auth/verify-email -H '$J' -d '{\"signupId\":\"$SIGNUP_ID\",\"code\":\"123456\"}'"
fi

# -----------------------------------------------------------------------------
h "11. Not run here: needs a phone / browser"
cat <<EOF
Google / Microsoft sign-up: open in a browser (needs GOOGLE_* / MICROSOFT_* in .env):
  $BASE/auth/oauth/google/start?companyName=Acme&companySize=51-200&country=IN

Two-step verification (signed-in user; codes come from your authenticator app):
  curl -s -X POST $BASE/auth/2fa/setup   -H "\$AUTH"                         # -> { secret, otpauthUrl }: add to the app
  curl -s -X POST $BASE/auth/2fa/enable  -H "\$AUTH" -H '$J' -d '{"code":"123456"}'   # -> { backupCodes: [...] } shown once
  # next password login returns { requires2fa:true, challengeId }; finish it with:
  curl -s -X POST $BASE/auth/2fa/verify  -H '$J' -d '{"challengeId":"<id>","code":"123456","trustDevice":true}'
  #   ...or with a backup code:  -d '{"challengeId":"<id>","backupCode":"abcde-fghjk"}'
  curl -s -X POST $BASE/auth/2fa/backup-codes -H "\$AUTH" -H '$J' -d '{"password":"<pw>","code":"123456"}'
  curl -s -X POST $BASE/auth/2fa/disable      -H "\$AUTH" -H '$J' -d '{"password":"<pw>","code":"123456"}'
EOF
