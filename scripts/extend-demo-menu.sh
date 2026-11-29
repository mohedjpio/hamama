set -e
API=http://localhost:3001/api/v1
# Resolve the demo owner dynamically: the newest user who owns the mtam-alnyl restaurant.
# Pass the owner email as $1 when known (seed scripts print it); otherwise look it up in the DB.
RID=$(node -e "
const { Client } = require('pg');
const c = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
c.connect().then(async () => {
  const r = await c.query(\"SELECT r.id, u.email FROM \\\"Restaurant\\\" r JOIN \\\"User\\\" u ON u.id = r.\\\"createdById\\\" WHERE r.slug = 'mtam-alnyl' ORDER BY r.\\\"createdAt\\\" DESC LIMIT 1\");
  console.log(r.rows[0].id + ' ' + r.rows[0].email);
  await c.end();
}).catch(e => { console.error(e.message); process.exit(1); });
")
EMAIL=${1:-$(echo "$RID" | cut -d' ' -f2)}
RID=$(echo "$RID" | cut -d' ' -f1)
TOKEN=$(curl -s -X POST $API/auth/login -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"password123\"}" | jq -r .accessToken)
[ "$TOKEN" = "null" ] && { echo "LOGIN FAILED for $EMAIL"; exit 1; }
MID=$(curl -s $API/restaurants/$RID/menus -H "authorization: Bearer $TOKEN" | jq -r '.[0].id')
echo "menu: $MID"
mkcat() { curl -s -X POST $API/restaurants/$RID/menus/$MID/categories -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "$1" | jq -r .id; }
mkprod() { curl -s -X POST $API/restaurants/$RID/categories/$1/products -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "$2" | jq -r .id; }
mkimg() {
  local URL=$(curl -s -X POST "$API/restaurants/$RID/uploads?kind=product" -H "authorization: Bearer $TOKEN" -F "file=@/tmp/dish-$2.png" | jq -r .url)
  curl -s -X POST $API/restaurants/$RID/products/$1/images -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "{\"url\":\"$URL\",\"altText\":\"$3\"}" | jq -r .id
}
C_STARTERS=$(mkcat '{"name":"مقبلات","nameEn":"Starters","nameFr":"Entrées"}')
C_FISH=$(mkcat '{"name":"أسماك","nameEn":"Fish","nameFr":"Poissons"}')
C_DESSERT=$(mkcat '{"name":"حلويات","nameEn":"Desserts","nameFr":"Desserts"}')
C_DRINKS=$(mkcat '{"name":"مشروبات","nameEn":"Drinks","nameFr":"Boissons"}')
echo "cats: $C_STARTERS $C_FISH $C_DESSERT $C_DRINKS"
P1=$(mkprod $C_STARTERS '{"name":"حمص بالطحينة","nameEn":"Hummus with tahini","nameFr":"Houmous au tahini","description":"حمص مهروس بالطحينة وزيت الزيتون البلدي","descriptionEn":"Silky chickpea puree with tahini and olive oil","descriptionFr":"Purée de pois chiches au tahini et huile d olive","basePrice":45}')
P2=$(mkprod $C_STARTERS '{"name":"فتة بالخل والثوم","nameEn":"Fattah","nameFr":"Fattah","description":"أرز وعيش محمص بصلصة الثوم والخل","descriptionEn":"Rice and crispy bread with garlic-vinegar sauce","descriptionFr":"Riz et pain croustillant, sauce ail-vinaigre","basePrice":65}')
P3=$(mkprod $C_STARTERS '{"name":"ورق عنب","nameEn":"Stuffed vine leaves","nameFr":"Feuilles de vigne","description":"ورق عنب محشي أرز وخلطة البهارات","descriptionEn":"Vine leaves stuffed with herbed rice","descriptionFr":"Feuilles de vigne farcies au riz épicé","basePrice":50}')
mkimg $P1 hummus "حمص بالطحينة"
mkimg $P2 fattah "فتة بالخل والثوم"
P4=$(mkprod $C_FISH '{"name":"سمك بلطي مشوي","nameEn":"Grilled tilapia","nameFr":"Tilapia grillé","description":"بلطي طازة مشوي على الفحم مع صلصة الليمون","descriptionEn":"Fresh charcoal-grilled tilapia with lemon sauce","descriptionFr":"Tilapia frais grillé au charbon, sauce citron","basePrice":140}')
P5=$(mkprod $C_FISH '{"name":"جمبري مقلي","nameEn":"Fried shrimp","nameFr":"Crevettes frites","description":"جمبري جامبو مقرمش مع صوص الكوكتيل","descriptionEn":"Crispy jumbo shrimp with cocktail sauce","descriptionFr":"Crevettes jumbo croustillantes, sauce cocktail","basePrice":180}')
P6=$(mkprod $C_FISH '{"name":"صنية سي فود","nameEn":"Seafood tray","nameFr":"Plateau de fruits de mer","description":"تشكيلة بحرية مشوية تكفي شخصين","descriptionEn":"Grilled seafood mix for two","descriptionFr":"Assortiment de fruits de mer grillés pour deux","basePrice":320}')
mkimg $P4 fish "سمك بلطي مشوي"
mkimg $P5 shrimp "جمبري مقلي"
P7=$(mkprod $C_DESSERT '{"name":"كنافة بالقشطة","nameEn":"Kunafa with cream","nameFr":"Kunafa à la crème","description":"كنافة ناعمة محشوة قشطة بلدي","descriptionEn":"Soft kunafa stuffed with fresh cream","descriptionFr":"Kunafa moelleuse fourrée à la crème fraîche","basePrice":55}')
P8=$(mkprod $C_DESSERT '{"name":"بسبوسة بالمكسرات","nameEn":"Basbousa with nuts","nameFr":"Basbousa aux noix","description":"بسبوسة ساخنة بشراب القطر والمكسرات","descriptionEn":"Warm semolina cake with syrup and nuts","descriptionFr":"Gâteau de semoule chaud au sirop et noix","basePrice":40}')
P9=$(mkprod $C_DESSERT '{"name":"أم علي","nameEn":"Om Ali","nameFr":"Om Ali","description":"حلوى ساخنة بالمكسرات والقشطة","descriptionEn":"Warm pastry pudding with nuts and cream","descriptionFr":"Pudding chaud aux noix et crème","basePrice":45}')
mkimg $P7 kunafa "كنافة بالقشطة"
mkimg $P8 basbousa "بسبوسة بالمكسرات"
P10=$(mkprod $C_DRINKS '{"name":"عصير مانجو طازة","nameEn":"Fresh mango juice","nameFr":"Jus de mangue frais","description":null,"descriptionEn":null,"descriptionFr":null,"basePrice":35}')
P11=$(mkprod $C_DRINKS '{"name":"قهوة تركي","nameEn":"Turkish coffee","nameFr":"Café turc","description":null,"descriptionEn":null,"descriptionFr":null,"basePrice":25}')
P12=$(mkprod $C_DRINKS '{"name":"كركديه مثلج","nameEn":"Iced hibiscus","nameFr":"Hibiscus glacé","description":null,"descriptionEn":null,"descriptionFr":null,"basePrice":20}')
echo "products done"
curl -s http://localhost:3001/api/v1/public/menus/mtam-alnyl | jq '{cats: [.menu.categories[] | {name, products: (.products|length), imgs: ([.products[].images|length]|add)}]}'
