#!/usr/bin/env bash
# Attach the bundled demo food photos (Wikimedia Commons, see
# docs/demo-photo-credits.md) to the demo restaurant's products by name.
# Usage: seed-demo-photos.sh <restaurant-id> <owner-email> [password]
set -u
RID=$1; EMAIL=$2; PASS=${3:-password123}
API=http://localhost:3001/api/v1
TOKEN=$(curl -s -X POST $API/auth/login -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" | jq -r '.accessToken')
[ "$TOKEN" = "null" ] && { echo "login failed"; exit 1; }
H="authorization: Bearer $TOKEN"
MENU=$(curl -s "$API/restaurants/$RID/menus" -H "$H" | jq -r '.[0].id')
add() { # <product-name> <file>
  local name=$1 file=$2
  local pid=$(curl -s "$API/restaurants/$RID/menus/$MENU/categories" -H "$H" | jq -r --arg n "$name" '[.[].products[]? | select(.name==$n)][0].id // empty')
  if [ -z "$pid" ]; then
    pid=$(curl -s "$API/public/menus/mtam-alnyl" | jq -r --arg n "$name" '[.menu.categories[].products[] | select(.name==$n)][0].id // empty')
  fi
  [ -z "$pid" ] && { echo "MISS $name"; return; }
  local have=$(curl -s "$API/public/menus/mtam-alnyl" | jq -r --arg p "$pid" --arg f "/uploads/$file" '[.menu.categories[].products[] | select(.id==$p)][0].images // [] | map(select(.url==$f)) | length')
  if [ "$have" != "0" ]; then echo "SKIP $name"; return; fi
  curl -s -X POST "$API/restaurants/$RID/products/$pid/images" -H "$H" -H 'content-type: application/json' \
    -d "{\"url\":\"/uploads/$file\",\"altText\":\"$name\"}" | jq -r --arg n "$name" '"OK \($n)"'
}
add "كباب حلبي" demo-kebab.jpg
add "بيتزا مشكلة" demo-pizza.jpg
add "سمك بلطي مشوي" demo-tilapia.jpg
add "حمص بالطحينة" demo-hummus.jpg
add "فتة بالخل والثوم" demo-fattah.jpg
add "ورق عنب" demo-vineleaves.jpg
add "جمبري مقلي" demo-shrimp.jpg
add "صنية سي فود" demo-seafood.jpg
add "كنافة بالقشطة" demo-kunafa.png
add "بسبوسة بالمكسرات" demo-basbousa.jpg
add "أم علي" demo-omali.jpg
add "عصير مانجو طازة" demo-mango.jpg
add "قهوة تركي" demo-turkishcoffee.jpg
add "كركديه مثلج" demo-hibiscus.png

# Remove older placeholder images so the real photos are what shows,
# and give the second سمك بلطي مشوي (أسماك category) the tilapia photo too.
CATS=$(curl -s "$API/restaurants/$RID/menus/$MENU/categories" -H "$H")
PRODS=$(for CID in $(echo "$CATS" | jq -r '.[].id'); do curl -s "$API/restaurants/$RID/categories/$CID/products" -H "$H"; done | jq -s 'flatten')
echo "$PRODS" | jq -r '.[] | (.images // [])[] | select(.url | test("demo-") | not) | .id' | while read -r IID; do
  curl -s -o /dev/null -X DELETE "$API/restaurants/$RID/product-images/$IID" -H "$H"
done
PID2=$(echo "$PRODS" | jq -r '[.[] | select(.name=="سمك بلطي مشوي" and ((.images // []) | map(select(.url|test("demo-"))) | length == 0))][0].id // empty')
if [ -n "$PID2" ]; then
  curl -s -o /dev/null -X POST "$API/restaurants/$RID/products/$PID2/images" -H "$H" -H 'content-type: application/json'     -d '{"url":"/uploads/demo-tilapia.jpg","altText":"سمك بلطي مشوي"}'
fi
echo "cleanup done"
