#!/bin/bash
TS=$(date +%s)
EMAIL="k6-$TS@load.test"
curl -sf -X POST http://127.0.0.1:3001/api/v1/auth/register -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"password123\",\"name\":\"K6\"}" >/dev/null || { echo "SEEDFAIL register"; exit 1; }
TOKEN=$(curl -sf -X POST http://127.0.0.1:3001/api/v1/auth/login -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"password123\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
[ -n "$TOKEN" ] || { echo "SEEDFAIL login"; exit 1; }
REST=$(curl -sf -X POST http://127.0.0.1:3001/api/v1/restaurants -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "{\"name\":\"K6 Restaurant $TS\"}")
RID=$(echo "$REST" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
SLUG=$(echo "$REST" | python3 -c "import sys,json;print(json.load(sys.stdin)['slug'])")
MENU=$(curl -sf -X POST http://127.0.0.1:3001/api/v1/restaurants/$RID/menus -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"name":"Main"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
CAT=$(curl -sf -X POST http://127.0.0.1:3001/api/v1/restaurants/$RID/menus/$MENU/categories -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"name":"Mains"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
for i in $(seq 1 5); do curl -sf -X POST http://127.0.0.1:3001/api/v1/restaurants/$RID/categories/$CAT/products -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "{\"name\":\"Dish $i\",\"basePrice\":45}" >/dev/null; done
curl -sf -X POST http://127.0.0.1:3001/api/v1/restaurants/$RID/menus/$MENU/publish -H "authorization: Bearer $TOKEN" >/dev/null
for f in "$SLUG" "$TOKEN" "$RID" "$MENU" "$CAT"; do [ -n "$f" ] || { echo "SEEDFAIL empty field"; exit 1; }; done
echo "EMAIL=$EMAIL"
echo "$SLUG $TOKEN $RID $MENU $CAT"
