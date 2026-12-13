# Loom walkthrough script (about 9 minutes)

A step-by-step script. **DO** is what to click or show. **SAY** is what to say, in simple words. You don't need to read it word for word; say it naturally in your own way.

---

## Before you record (2 minutes)

1. Open <https://weather-routing-api-beta.vercel.app/api/health/> once and wait for the text to appear. This wakes the server up so the demo is fast.
2. Open <https://weather-routing-web.vercel.app> in a new tab and check it says **Server ready** in the top-right corner.
3. Open the code in your editor with these files in tabs, in this order:
   - `backend/trips/services/trip_planner.py`
   - `backend/trips/domain/risk.py`
   - `backend/trips/domain/recommendation.py`
   - `frontend/src/components/MapView.tsx`
4. Open the GitHub repository page in another tab.
5. Close other tabs and notifications. Make the browser full screen.

---

## Part 1 – Introduction (0:00 – 0:40)

**DO:** Show the app's start page (before planning a trip).

**SAY:**
> "Hi, I'm Mustehsan. This is my solution for the Weather-Aware Truck Routing assessment.
> The idea is simple: a truck driver wants the safest route. The app finds up to three truck routes, checks the weather along each one at the time the truck will actually be there, and recommends the safest route.
> The frontend is React with TypeScript, and the map uses MapLibre. The backend is Django with Django REST Framework. For data I use free services: Valhalla for truck routes, Open-Meteo for weather forecasts, and Photon for place search."

---

## Part 2 – Plan a trip (0:40 – 1:30)

**DO:** Point at the green **Server ready** chip in the top-right corner.

**SAY:**
> "This chip shows the backend is up and ready."

**DO:** Click **Origin**, type **Dallas**, and pick "Dallas, Texas" from the list. Then click **Destination**, type **Houston**, and pick it.

**SAY:**
> "I type a city and pick it from the suggestions. The search goes through my backend, so the browser never calls the search service directly."

**DO:** Point at **Departure**, **Weather checkpoint every** and **Cargo weight**. Leave departure as it is, spacing **25 miles**, cargo **38000**.

**SAY:**
> "Here I choose the departure time, how often to check the weather (every 10, 25 or 50 miles), and the cargo weight. The cargo weight matters because heavy trucks are more at risk in strong wind."

**DO:** Click **Plan routes**. Point at the "Planning routes…" message while it loads.

**SAY:**
> "Now the backend gets the routes, places checkpoints along each one, works out when the truck reaches each checkpoint, and gets the weather forecast for that exact time."

---

## Part 3 – Recommendation and route cards (1:30 – 2:45)

**DO:** Point at the green **Recommended** box on the left.

**SAY:**
> "This is the recommendation. It follows the assessment's order: fewest Severe miles first, then fewest High miles, then lowest average risk, then shortest travel time. The sentence explains which of these decided it, with the numbers."

**DO:** Scroll down to the **Route options** row with the three cards.

**SAY:**
> "Here are the three routes side by side, in ranked order. Each card shows the distance, driving time, arrival time, how many miles are Severe or High risk, and the average risk.
> Some cards say **Detour alternative**. Valhalla often gives back only one or two routes, so my backend asks for real detours that go through a point beside the main route. It keeps a detour only if it's really different, not too long, and doesn't go back on itself. I never make up a route; if only two good routes exist, the app shows two and says so."

**DO:** Click a different route card, then scroll up to show the map has changed.

**SAY:**
> "When I click a card, that route is highlighted on the map, and the checkpoint table below switches to it."

**If the result shows "No safe route":** click a red or dark-red checkpoint to show the cause, then say "Right now every route has No Travel weather somewhere, for example rain over one inch per hour. The assessment says that's No Travel, so the app refuses to recommend any route. That's the safe answer." Then continue normally.

---

## Part 4 – The map (2:45 – 4:15)

**DO:** Point at the coloured route lines and their labels (for example "Route A · 240 mi · 3 h 45 min").

**SAY:**
> "All three routes are on the map, each in its own colour, with a label showing its distance and driving time. The selected route is thicker and on top."

**DO:** Point at the coloured dots along the routes, then at the legend under the map.

**SAY:**
> "These dots are the weather checkpoints, every 25 miles. The colour shows the risk: green is Low, yellow Moderate, orange High, red Severe, dark red No Travel. A grey question mark means the weather couldn't be loaded, and I never show that as safe."

**DO:** Click on a route line (not on a dot).

**SAY:**
> "If I click a route, I get its summary: distance, time, arrival, risk miles and the main roads."

**DO:** Zoom in a little with the mouse wheel and click a checkpoint dot.

**SAY:**
> "If I click a checkpoint, I see the mile, the time the truck arrives there, and the forecast at that time: wind, rain and snow, each with its own risk level. If the cargo weight rule changed the risk, it shows here in red."

**DO:** Close the popup with the × button.

---

## Part 5 – Weather heatmap and slider (4:15 – 5:15)

**DO:** Point at the toolbar above the map.

**SAY:**
> "This is the weather heatmap along the route corridor. The colour shows how strong the weather is."

**DO:** Change the menu from **Wind speed** to **Rain**, then to **Snowfall**, then back to **Wind speed**.

**SAY:**
> "I can switch between wind, rain and snow. The colour scale uses the same thresholds as the risk rules."

**DO:** Drag the slider slowly to about **+24 h**, then press the **Play** button and let it run for a few seconds. Press it again to pause.

**SAY:**
> "The slider moves through the next 48 hours from departure. It's smooth because all 48 hours of data are loaded once; the slider only changes which hour is drawn.
> This yellow ringed dot shows where the truck should be at that hour on the selected route, so you can see if the truck and the bad weather meet."

---

## Part 6 – Checkpoint table (5:15 – 6:00)

**DO:** Scroll down to the **Checkpoints** table.

**SAY:**
> "This table lists every checkpoint on the selected route: the mile, arrival time, wind, rain, snow, the risk, and why."

**DO:** Click the **Risk** column header to sort, then use the **Show** menu to pick one risk level, then set it back to **All risk levels**.

**SAY:**
> "I can sort by risk or wind and filter by risk level."

**DO:** Click any row (for example "100 mi").

**SAY:**
> "And if I click a row, the map jumps to that checkpoint and opens its details."

---

## Part 7 – A long trip (6:00 – 6:45)

**DO:** Scroll up. Change Origin to **Chicago** and Destination to **Denver**. Keep 25 miles and click **Plan routes**.

**SAY:**
> "Now a longer trip: Chicago to Denver, about a thousand miles and more than forty checkpoints per route. The app still finds three routes and checks the weather along all of them."

**DO:** When the result appears, drag the heatmap slider a little and click one checkpoint.

---

## Part 8 – How the code works (6:45 – 8:30)

**DO:** Switch to your editor and show `trip_planner.py`.

**SAY:**
> "This file is the main flow on the backend. It checks the input, gets the routes, places the checkpoints, works out arrival times, gets the weather, scores the risk, and ranks the routes.
> Before asking for any weather, it reserves the cost against a budget, so the app stays inside the free weather service's limits."

**DO:** Show `risk.py`.

**SAY:**
> "This is the risk logic. The wind, rain and snow tables come straight from the assessment. Then the cargo rules: 55 mph or more is No Travel for any truck, 45 to 54 mph with more than 30,000 pounds is No Travel, and 35 to 44 mph with more than 40,000 pounds is Severe. The final risk at a checkpoint is the worst of wind, rain and snow.
> One detail: routing needs the full truck weight, so I add an assumed 35,000 pounds for the tractor and empty trailer. But the cargo rules use only the cargo weight, as the assessment says."

**DO:** Show `recommendation.py`.

**SAY:**
> "This file ranks the routes in the assessment's order. I also added one safety rule: a route with any No Travel section, or with too much missing weather, is never recommended."

**DO:** Show `MapView.tsx` briefly.

**SAY:**
> "On the frontend, the map gets the data once per trip. Changing the route or moving the slider only changes the style, not the data, which keeps everything fast."

---

## Part 9 – Tests, limits and close (8:30 – 9:30)

**DO:** Show the GitHub repository page and point at the green tick next to the latest commit.

**SAY:**
> "The project has 227 backend tests and 97 frontend tests, and they run automatically on every push. I also checked the live data with a separate script: the weather values matched Open-Meteo directly, and every risk level matched the assessment's rules.
> To be honest about the limits: arrival times don't include rest breaks or traffic, the forecast is hourly, and the free services can sometimes be slow. Three routes aren't possible for every trip; when they're not, the app says so instead of inventing one.
> The app is hosted on Vercel, and everything uses free services. The README and the docs folder explain the design in more detail.
> Next, I'd add driver rest stops to the arrival times and saved trips. Thanks for watching."

**DO:** Stop the recording.

---

## If something goes wrong while recording

| What happens | What to do or say |
| --- | --- |
| The chip says "Starting server…" | Wait a few seconds; it turns to "Server ready" by itself. |
| Planning takes long | Say: "The free routing server can be a bit slow; it usually takes a few seconds." |
| Only 2 routes appear | Point at the blue notice and say: "Here only two different routes exist, so the app shows two instead of inventing one." |
| "Too many requests right now" | Wait one minute. The app allows 6 trip plans per minute. |
| Recommendation says "No safe route" | Use the line in Part 3: very heavy weather means No Travel, so no route is recommended. |
| All weather is calm (all green) | Say: "Today the weather is calm, so all checkpoints are Low. The same logic marks them red when a storm is forecast." Then show `risk.py` in Part 8. |
