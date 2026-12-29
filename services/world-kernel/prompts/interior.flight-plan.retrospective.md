---
id: interior.flight-plan.retrospective
version: 5
depth: deep
cache: thread
latency: minutes
extends: interior.flight-plan
---
For this retrospective horizon, choose physicalPlaceRef only from externalContext.availablePlaces and set newPlace to null. Do not propose new destinations: today's newly discovered places cannot be inserted into this historical life.
For each stop, doing is one of the chosen place's activities (availablePlaces activities) this Thread did there, or null when none fits or the place lists none.
