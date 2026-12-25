# Unshell Express API

See the [root guide](../README.md) for setup, operational checks and data handling. All paths below use the /api prefix. Authenticated requests carry the signed token as a Bearer authorization header. History, watchlist and activity queries use the authenticated user ID.

| Method and route | Behavior |
| --- | --- |
| POST /auth/register, /auth/login | Create an account or sign in |
| GET /auth/me, POST /auth/logout | Read the current profile or revoke sessions |
| POST /investigate | Investigate a UK company number supplied as crn |
| POST /investigate/document | Upload a PDF in the file field |
| GET /progress/:uuid | Read the stage associated with an optional X-Progress-Id header |
| GET /history, GET or DELETE /history/:id | List cases, open a saved result or delete it |
| POST /approve/:id | Attach evidence to an owned unresolved case as a new case |
| POST /history/:id/reviews | Record a decision and supporting text |
| POST /history/:id/ask | Request optional Gemini evidence selection for a question |
| GET /workspace, GET /activity | Read the dashboard or recent events |
| POST /workspace/watch | Start monitoring a saved CRN |
| POST /workspace/watch/:crn/check | Check now |
| DELETE /workspace/watch/:crn | Remove a watch |

The two initial investigation endpoints accept guests. Only signed-in results persist. A progress ID is a random UUID and exposes only a stage and percentage. The AI service must remain private.
