# DAVITA UI — REST API Documentation

REST (Representational State Transfer) is an HTTP API style where
**resources** live at URLs and standard **verbs** act on them:

| Verb | Meaning | DAVITA example |
|---|---|---|
| `GET` | Read resource(s) | `GET /api/patients` → all patients |
| `POST` | Create / action | `POST /api/encounters` → new encounter |
| `PUT` | Replace/update | `PUT /api/products/4` → update product |
| `DELETE` | Remove | `DELETE /api/treatments/9` |
| `OPTIONS` | CORS preflight | handled automatically |

Everything is **stateless JSON over HTTP** — no session cookies, every
request carries its own credentials.

## Base URL & conventions

```
http://localhost:5000/api
```

- Request bodies: `Content-Type: application/json`
- Success: `200` (read/update/delete), `201` (create)
- Errors always return the same shape:

```json
{ "errors": ["patient_id is required", "modality must be one of [...]"] }
```

| Code | When |
|---|---|
| 400 | validation failed — see `errors` |
| 401 | missing/invalid token or bad credentials |
| 403 | authenticated but role too low |
| 404 | unknown route or record |
| 409 | conflict — duplicate, unique field, or delete-protected link |
| 500 | unexpected server/database error |

## Authentication

Every route except `/api/auth/login` requires:

```
Authorization: Bearer <token>
```

```
POST /api/auth/login        {"username":"admin","password":"davita"}
    → 200 {"token":"…","user":{"id":1,"username":"admin","role":"admin"}}
    → 401 {"errors":["invalid username or password"]}

GET  /api/auth/me           → {"user":{"id":1,"username":"admin","role":"admin"}}
```

### Role required per operation

| Operation | Minimum role |
|---|---|
| `GET` | `viewer` |
| `POST`, `PUT` | `registrar` |
| `DELETE`, `/api/users*` | `admin` |

## Generic entity CRUD

`<entity>` ∈ `patients` · `physicians` · `facilities` · `insurers` ·
`treatments` · `products`

```
GET    /api/<entity>            list  (patients also supports ?q=search)
POST   /api/<entity>            create → 201 (returns saved row)
GET    /api/<entity>/<id>       read one → 404 if missing
PUT    /api/<entity>/<id>       replace fields → 409 on unique violation
DELETE /api/<entity>/<id>       remove → 409 if referenced by other rows
```

Notable entity rules:

- **patients** — MRN auto-assigned `DAV-######`, immutable. Duplicate
  `first_name`+`last_name`+`date_of_birth` → `409` with `duplicate_of`;
  resend with `"allow_duplicate": true` to override.
- **products** — `sku` unique; `is_active` false = soft-delete (stays on
  historical encounter lines); delete blocked if referenced (409).

## Insurance coverage (nested under patient)

```
GET  /api/insurance                              all coverage, joined
GET  /api/patients/<pid>/insurance               patient's coverage rows
POST /api/patients/<pid>/insurance               create → 201
GET  /api/patients/<pid>/insurance/<iid>         one row
PUT  /api/patients/<pid>/insurance/<iid>         update
DELETE /api/patients/<pid>/insurance/<iid>       remove + clean orphans
```

Body: `priority_order` (1/2/3, unique per patient), `insurer_id` or
`payer_name`/`payer_code`, `policy_number`, `group_number`, `plan_type`,
`effective_date`, `termination_date`, `subscriber_rel`,
`subscriber_first_name/last_name/dob`, `copay_primary_care`,
`copay_specialist`, `is_verified`, `verification_date`.
Medicare payers require an MBI-formatted `policy_number` (`1EG4-TE5-MK73`).
Legacy flat payloads (`priority`, `policy_no`, `payer_code`) are accepted.

## Encounters (transactional)

```
GET    /api/encounters               all encounters + child sets
POST   /api/encounters               create → 201
GET    /api/encounters/<id>          one encounter + child sets
PUT    /api/encounters/<id>          update; replaces only the child keys sent
DELETE /api/encounters/<id>          removes encounter + all children
GET    /api/patients/<pid>/encounters  same shape, filtered to patient
```

**Header fields:** `patient_id`*, `physician_id`*, `facility_id`*,
`coverage_id`, `encounter_date`* (`YYYY-MM-DD[ HH:MM]`),
`encounter_type`* (menu), `status` (menu, default `Scheduled`),
`clinical_notes`.

**Child sets** (all optional arrays, validated, committed atomically with
the header — any bad row rolls everything back):

```jsonc
{
  "products": [
    {"product_id": 1, "quantity": 1, "lot_number": "LOT-88412A",
     "unit_price_at_time": 42.50}        // product must exist & be active
  ],
  "labs": [
    {"test_code": "K", "result_value": "4.6"}   // test_code from lab menu;
  ]                                          // units/range auto-filled,
                                             // flag auto-derived or set
  "medications": [
    {"drug_name": "Epoetin Alfa", "dose": "4000 units",
     "route": "IV", "frequency": "end of dialysis",
     "status": "Administered"}
  ],
  "treatment": {                        // single object or null, 0..1 rows
    "modality": "In-Center Hemodialysis", "duration_minutes": 240,
    "blood_flow_ml_min": 400, "dialysate_flow_ml_min": 600,
    "ultrafiltration_goal_ml": 2200, "access_type": "AV Fistula",
    "pre_weight_kg": 72.8, "post_weight_kg": 70.6,
    "dry_weight_kg": 70.2, "treatment_notes": "Tolerated well"
  }
}
```

On PUT: send `products`/`labs`/`medications` to replace those rows, omit a
key to keep existing rows, `"treatment": null` deletes the run-sheet.

Response adds joined names (`patient_name`, `mrn`, `physician_name`,
`facility_name`, `payer_name`) plus `products` (with `sku`,
`product_name`, `billable_code`), `labs`, `medications`, `treatment`.

## Users (admin only)

```
GET    /api/users
POST   /api/users          {"username":"rn1","password":"≥6 chars","role":"viewer"}
PUT    /api/users/<id>     {"role":"registrar","password":"new"}  (password optional)
DELETE /api/users/<id>     cannot delete yourself
```

## System endpoints

```
GET /api/options         all menu datasets (races, ethnicities, languages,
                         payers, plan types, facility types, modalities,
                         product categories/UoM, encounter types/statuses,
                         lab tests+flags, med routes/statuses, access types)
GET /api/summary         {patients, physicians, facilities, coverages,
                          insurers, recent_patients[]}
GET /api/relationships   {nodes[], links[]} for the network graph —
                         assigned physician, registered at, treated at,
                         has patients at
```

## Example session

```bash
# 1. log in
TOKEN=$(curl -s -X POST localhost:5000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"davita"}' | jq -r .token)

# 2. create an encounter with labs + charge lines (atomic)
curl -s -X POST localhost:5000/api/encounters \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{
    "patient_id":4,"physician_id":2,"facility_id":64,
    "encounter_date":"2026-11-13 09:00",
    "encounter_type":"In-Center Hemodialysis","status":"Completed",
    "labs":[{"test_code":"K","result_value":"4.6"}],
    "products":[{"product_id":1,"quantity":1,
                 "lot_number":"LOT-88412A","unit_price_at_time":42.50}]
  }'
```
