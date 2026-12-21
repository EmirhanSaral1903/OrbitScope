# Yayın ve güvenlik rehberi

[Ana sayfa](../README.md) · [Canlı demo](https://emirhansaral1903.github.io/OrbitScope/)

## GitHub Pages

Pages, `site/` içindeki tanıtımı, gerçek TESS eğrisinin tarayıcıda faz katlamasını ve önceden hesaplanmış deney sonuçlarını yayımlar. `node build-site.js` çıktısı `_site/` dizinidir. `pages.yml` iş akışı bu dizini yayımlar. Depo ayarlarında Pages kaynağı GitHub Actions olmalıdır.

Tam uygulama `/api` uç noktaları, Python süreçleri ve dosya depolaması kullanır. Bu nedenle ayrı bir web servisi gerekir. Servis kurulduktan sonra depoda `ORBITSCOPE_LIVE_URL` Actions değişkenini HTTPS adresine ayarlayıp Pages iş akışını yeniden çalıştırabilirsiniz. Bu bağlantı operatör girişini açar.

## Docker

Dockerfile Node.js 22, bilimsel Python ve ayrı TRICERATOPS ortamını kurar. İmajın oluşturulması internet erişimi gerektirir. GitHub Actions Docker imajını oluşturur ve `/healthz` uç noktasını kontrol eder.

```sh
docker build -t orbitscope .
```

Genel ağda `ORBITSCOPE_PUBLIC_ORIGIN` gerçek HTTPS origin değeri ve `ORBITSCOPE_ACCESS_TOKEN` en az 32 karakterlik rastgele bir sır olmalıdır. Anahtarı kaynak koda veya herkese açık kayıtlara yazmayın. Yerel HTTP testi için aşağıdaki komutta sır değerini değiştirin.

```sh
docker run --rm -p 127.0.0.1:3000:3000 -e ORBITSCOPE_ACCESS_TOKEN=YOUR_RANDOM_SECRET -e ORBITSCOPE_PUBLIC_ORIGIN=http://127.0.0.1:3000 -e ORBITSCOPE_INSECURE_HTTP=1 orbitscope
```

HTTP istisnası yalnızca loopback origin adresleri için geçerlidir. Portu `127.0.0.1` ile sınırlı tutun ve bu istisnayı genel sunucuda kullanmayın.

## Render

[Render Blueprint](https://render.com/docs/blueprint-spec) için depodaki `render.yaml` dosyası Docker tabanlı ücretsiz web servisi tanımlar. Render hesabında Blueprints bölümünden bu depoyu bağlayıp Blueprint oluşturun. Render erişim anahtarını üretir ve servis adresini `RENDER_EXTERNAL_URL` ile sağlar. Özel alan adı kullanılırsa `ORBITSCOPE_PUBLIC_ORIGIN` değerini bu HTTPS adresine ayarlayın.

Servis açıldığında `/login` sayfasında Render ortamındaki `ORBITSCOPE_ACCESS_TOKEN` ile giriş yapın. Anahtarı yalnızca güvenilir operatörlerle paylaşın. `/healthz` herkese açıktır. Tam uygulama henüz bir Render hesabına dağıtılmadı.

## Erişim ve kaynak sınırları

Genel mod imzalı, sekiz saatlik HttpOnly ve Secure oturum çerezi kullanır. Yazma isteklerinde origin kontrolü yapılır. Giriş denemeleri dakikada 5, API istekleri dakikada 120, yazma istekleri dakikada 12 ile sınırlıdır. Aynı anda en fazla üç API isteği ve bir arka plan araştırma işi çalışır. Genel modda zamanlanmış otomasyon kapalıdır. Bunlar tek operatörlü kullanım içindir. Çok kullanıcılı dağıtım için ayrı kimlik yönetimi, dağıtık sınırlar ve işçi altyapısı gerekir.

Render'ın ücretsiz dosya sistemi geçicidir. Kalıcı kayıt için uygun bir disk planı seçin ve `/var/lib/orbitscope` yolunu kalıcı diske bağlayın. Disk ve ücretler için [Render belgelerine](https://render.com/docs/disks) bakın. Yedekleme ve kaynak kapasitesi özellikle uzun taramalar için ayrıca planlanmalıdır.
