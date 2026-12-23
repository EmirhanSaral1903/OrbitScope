# Bilimsel yöntem ve deneyler

[Ana sayfa](../README.md)

OrbitScope, ışık eğrilerindeki geçiş sinyallerini inceler. Bir sinyalin aday olarak sıralanması gezegen olduğunu doğrulamaz. Yıldız etkinliği, yakın kaynaklar ve çift yıldız tutulmaları benzer düşüşler üretebilir.

## Veri ve yöntemler

- **Kepler ve TESS** verileri NASA Exoplanet Archive ve MAST üzerinden alınır. Hazır örneklerin kaynak adresleri ilgili JSON dosyalarında bulunur.
- **Geçiş araması** dönem, merkez zamanı, süre ve derinlik tahmin eder. Kısa periyot araçları kutu biçimli geçiş araması ve Astropy BLS karşılaştırması sunar.
- **Kontroller** tek/çift geçiş derinliklerini, ikincil tutulmayı, piksel farkını ve Gaia komşularını inceler. TRICERATOPS, ayrı ortamda FPP ve NFPP gibi model sonuçları üretir.
- **Uzun periyot araması** sektörleri ayrı normalize eder, gözlem boşluklarını korur ve en az iki ölçülebilir olayı eşleştirir. NASA TOI ephemerisleriyle bilinen geçişleri maskeler. En fazla 80 olay ve 1.000 başlangıç ephemerisi incelenir.
- **Tek geçiş aralıkları** yıldız yoğunluğu, geçiş geometrisi, dışmerkezlik öncülü ve yaklaşık gözlem pencerelerine bağlıdır. Aralıklar model varsayımlarına duyarlıdır ve tek başına ölçülmüş bir yörünge periyodu sağlamaz.

## Sonuçları nasıl okumalı?

### OrbitScope 4.8: katlamalı BLS tohumları ve aranabilirlik işareti

**Katlamalı BLS tohumları** (`long-search.py`, `foldedSeeds`, `search()` içinde varsayılan açık). 4.7'nin tamlık testi, uzun aramanın periyodu yalnızca tek başına SNR ≥ 5 olan olay çiftlerinden kurduğunu gösterdi. Bu yüzden çok sayıda sığ geçişi olan sinyaller kaçıyordu. Değişiklikler:

- Her `search()` çağrısında bir kez, 0,04 günlük binlenmiş eğri üzerinde astropy BLS çalışır. Periyot aralığı, gözlem süresinin üçte biriyle sınırlıdır (en az 3 geçiş).
- Periyot adımı: epoch, gözlem süresi boyunca Güneş benzeri yıldızda merkezi geçiş süresinin %25'i kadar kayabilir. 35 sektörde yaklaşık 74 bin periyot ve yaklaşık 18 saniye sürer.
- En güçlü 20 farklı tepe, çift tohumlarıyla birlikte aynı skorlama, veto ve iyileştirme adımlarından geçer. Sonraki sinyaller ve null araması da aynı tohumları kullanır; null için BLS ters çevrilmiş eğride ayrıca çalışır.
- Katlamalı tohumlar açıkken, en az 3 kapsanan olayı olan bir sinyal, "en az iki olay 3σ'yı geçmeli" koşulunu sağlamasa da kabul edilir. Kör taramanın "iki olay" ölçütü de bu sürümde aynı biçimde gevşer (`criteria(..., folded=True)`).

**Aranabilirlik işareti.** Arama sonucu artık 6 saatlik gürültüyü (`noise6hPpm`: bin saçılması × 0,24 günlük kırmızı gürültü β'sı) ve `searchable` alanını içerir (≤ 500 ppm). 4.7 tamlık testinde 600 ppm üstündeki 6 yıldızın hiçbirinde enjeksiyon bulunamamıştı. 500 ppm, bu gözleme dayanan yuvarlak bir eşiktir, kalibre edilmiş değildir. Kör taramada 30 yıldızın 6'sı aranamaz çıkıyor; tek aday olan TIC 141026959 (tutulan çift, 913 ppm) da bunlardan biri.

**Kör tarama.** `duo-search.py` artık üç sürümü çalıştırabilir: `--pipeline registered` (varsayılan, ön kayıtlı), `4.7` (veto) ve `current` (veto ve katlamalı tohumlar). Kayıtlı ve 4.7 sonuçları değişmedi; yalnızca `noise6hPpm` ve `searchable` alanları eklendi. Güncel sürüm 87 sinyal üretiyor; aday yine yalnızca TIC 141026959. Medyan null SNR 7,5'ten 9,2'ye çıktı. 4.7'de 12 yıldızın null değeri yoktu, çünkü ters çevrilmiş eğride hiçbir çift yeterince güçlü değildi; katlamalı arama bu yıldızlarda da null üretiyor.

**Tamlık** ([data/duo-search/completeness.json](../data/duo-search/completeness.json), [şekil](figures/completeness.png)). Aynı 1440 deneme, aynı tohumla:

| P \ R | 2 R⊕ | 3 R⊕ | 4 R⊕ | 6 R⊕ |
| --- | --- | --- | --- | --- |
| 25 gün | 0 → 3 | 6 → 14 | 30 → 38 | 55 → 63 |
| 50 gün | 1 → 3 | 9 → 9 | 22 → 24 | 57 → 57 |
| 100 gün | 1 → 1 | 6 → 6 | 14 → 14 | 52 → 45 |
| 200 gün | 0 → 0 | 4 → 3 | 8 → 7 | 30 → 28 |

(4.7 → 4.8, 90 deneme üzerinden; 200 gün 3 R⊕ hücresinde 89.)

- Toplam geri bulma 295'ten 315'e çıktı. Kazanç 25 günde (3–6 R⊕, her hücrede +8) toplanıyor, yani beklenen yerde: çok geçişli, sığ sinyaller.
- 100 günlük 6 R⊕ hücresinde 7 kayıp var. Nedeni null düzeyinin yükselmesi.
- Bulunup kayıtlı ölçütlerde elenen deneme sayısı 80'den 203'e çıktı; elenme nedenleri SNR < 1,5 × null 198, SNR < 10 73, olay kontrolü 5. Olay başına SNR < 5 olan denemelerde bulunma 10'dan 33'e çıktı, ama 101'i SNR < 10 veya null ölçütüyle eleniyor. Darboğaz artık algılama değil, sabit SNR ≥ 10 ve 1,5 × null eşikleri.
- Aranabilir 24 yıldızla sınırlayınca oranlar yükselir (25 gün 6 R⊕: 63/72 = %88), çünkü değişken yıldızlarda neredeyse hiçbir enjeksiyon bulunmuyor.

**Diğer testler (4.7 → 4.8):**

| Test | 4.7 | 4.8 |
| --- | --- | --- |
| Uzun enjeksiyon (973): doğru periyot / 1. sırada / ilk 3'te / alias listesinde | 199 / 219 / 260 / 333 | 210 / 220 / 261 / 342 |
| validation5 (190): doğru periyot / 1. sırada / ilk 3'te / alias listesinde | 20 / 32 / 39 / 75 | 23 / 24 / 30 / 86 |
| Bilinen 30 gezegen, ilk 14 sektör: kör / 3 sinyalden birinde / kardeşler maskeli | 10 / 13 / 12 | 10 / 12 / 13 |
| Bilinen 30 gezegen, tüm sektörler: kör / 3 sinyalden birinde / kardeşler maskeli | 12 / 15 / 15 | 13 / 15 / 16 |
| Uzun null testi: %90 / %99 / en büyük | 8,9 / 11,1 / 15,8 | 9,6 / 13,7 / 17,7 |

validation5'te "1. sırada" sayısındaki düşüşün (32 → 24) 11 denemelik kaybı tek yıldızdan (TIC 374829238, 30 gün) geliyor. Bu denemelerde 4.7 de enjeksiyonu bulamamıştı: periyodu 30,2 gün olan ama epoch'u tutmayan bir çift raporluyordu ve periyot toleransı içinde kaldığı için "1. sırada" sayılıyordu. 4.8'de bu yıldızda 30,39 günlük, 2,2 saatlik, SNR 9,4 bir sistematik çift öne çıkıyor. Uzun null testinin en büyük değeri (17,7) de bu yıldızdan geliyor.

Bilinen gezegen testinde (ilk 14 sektör, kör, 3 sinyal) 75 sinyalin 31'i bilinen bir gezegene karşılık geliyor (4.7: 62'nin 26'sı). Null ve olay kontrolü filtreleri birlikte bunların 17'sini, karşılık gelmeyen 44 sinyalin 6'sını tutuyor.

**Yapılmayan: yıldız başına eşik kalibrasyonu.** Tamlık satırları elenen tespitlerin SNR'ını saklamıyor ve her yıldızın tek bir null değeri var. Bu 30 yıldızda yapılacak bir kalibrasyon, değerlendireceği veriye göre ayarlanmış olur. Doğru yol, her yıldız için çok sayıda null üretmek ve farklı yıldızlarda yeni bir ön kayıtlı tarama yapmaktır. Proje bu noktada bitirildi.

### OrbitScope 4.7: eksik olay vetosu, tamlık, Gaia RUWE ve TESS EB kataloğu

**Eksik olay vetosu** (`long-search.py`, `eventConsistency`, varsayılan açık). Bir periyot adayı, iyi kapsanan ama düşüş göstermeyen öngörülen olayları artık hesaba katar:

- İyi kapsanan olay: en az 3 nokta ve medyan olay kapsamasının en az yarısı. Kısmen kapsanan olaylar atlanır, çünkü kutu modeli onlarda yanlı derinlik verir.
- "Zayıf" olay: derinliği ortalama derinliğin yarısından az olan iyi kapsanan olay.
- Zayıf olayların birleşik derinliği, ortalamanın yarısının kırmızı gürültü hatasıyla 3σ altındaysa aday reddedilir.

Önce, olay derinliklerinin dağılımıyla (Birge oranı) SNR'ı küçülten yumuşak bir ceza denendi. Bilinen gezegenlerde (ilk 14 sektör, kardeşler maskeli) doğru periyot 13/30'dan 10/30'a düştü. HD 95338 b ve HD 17156 b'de olay derinlikleri kırmızı gürültü hatasının 4–5 katı saçılıyor; ceza gerçek sinyalleri de vuruyordu. Bu yüzden yalnızca belirgin biçimde eksik olayları reddeden veto seçildi.

| Test | Veto yok | Veto |
| --- | --- | --- |
| Uzun enjeksiyon (973 gözlenebilir): doğru periyot / 1. sırada / alias listesinde | 192 / 211 / 309 | 199 / 219 / 333 |
| validation5 (190): doğru periyot / 1. sırada / alias listesinde | 20 / 33 / 76 | 20 / 32 / 75 |
| Bilinen 30 gezegen, ilk 14 sektör, kör / kardeşler maskeli | 10 / 13 | 10 / 12 |
| Bilinen 30 gezegen, tüm sektörler, kör / kardeşler maskeli | 12 / 15 | 12 / 15 |
| Bilinen 30 gezegen, karşılık gelmeyen sinyallerden null filtresini geçen | 11/36 | 10/36 |
| Uzun null testi (10 yıldız, 210 gerçekleme): %90 / %99 / en büyük | 9,4 / 28,0 / 33,3 | 8,9 / 11,1 / 15,8 |
| Kör tarama: kayıtlı ölçütleri geçen sinyal | 1 | 1 |

Null testinde pi Men'in 33,3'lük null sinyali vetoyla kayboldu (bu yıldızda en büyük null artık 7,0). Kayıp tek hedeften: TOI-1246 e (37,9 gün) artık 3 katı periyotta (113,7 gün) bulunuyor. Tüm sektörlerle kayıp yok.

Kör taramada, 4.6'da elle incelenen iki "eksik olaylı" sinyalin durumu (ikisi de boşluk düzeltmesinden sonra zaten olay kontrolüyle reddediliyordu):

- TIC 40802388, 143,7 gün: Veto bu periyodu reddediyor. Arama 105,2 güne kayıyor; o sinyal de SNR < 1,5 × null ve olay kontrolüyle eleniyor.
- TIC 294979328, 217,1 gün: Veto bu sinyali reddetmiyor. Düşüş göstermeyen iki olay veri boşluklarının yakınında ve "iyi kapsanan" sayılmıyor. Sinyal yine olay kontrolüyle eleniyor.

Kalan aday yine TIC 141026959 (tutulan çift). Veto, kapsaması kısmi olan olaylara bakmadığı için eksik olay sorununu yalnızca kısmen çözer.

Ön kayıtlı analiz vetodan önce yazıldığı için birincil sonuç (`data/duo-search/results.json`) vetosuz kalır; vetolu sürüm `results-veto.json` dosyasındadır.

**Kör taramanın tamlığı** (`completeness.py --pipeline 4.7`, [data/duo-search/completeness-4.7.json](../data/duo-search/completeness-4.7.json)). Aynı 30 yıldızın aynı TESS-SPOC eğrilerine yapay geçiş eklendi ve kayıtlı ölçütler (`duo-search.py` içindeki `criteria`) değiştirilmeden uygulandı.

- Izgara: P = 25, 50, 100, 200 gün; R = 2, 3, 4, 6 R⊕; yıldız ve hücre başına 3 deneme (1440 deneme).
- Derinlik (R/R★)², R★ TIC'den. Süre, merkezi geçiş süresinin √(1 − b²) katı; b ~ U(0; 0,9), yoğunluk TIC'den. Epoch tekdüze.
- Olay kontrolü, yapay geçişin aynı biçimde çarpıldığı FITS akısı üzerinde çalışır.
- Bir deneme, raporlanan üç sinyalden biri periyodu %1 ve epoch'u tutturur ve tüm ölçütleri geçerse "bulundu" sayılır. Null SNR yıldızın enjeksiyonsuz aramasından alınır.
- Arama 4.7 sürümüyle (veto açık) yapıldı. Kayıtlı sürümün (veto kapalı) tamlığı ayrıca ölçülmedi; iki sürüm bu yıldızlarda aynı aday listesini veriyor.

Bulunan / gözlenebilir deneme (en az iki olay veride):

| P \ R | 2 R⊕ | 3 R⊕ | 4 R⊕ | 6 R⊕ |
| --- | --- | --- | --- | --- |
| 25 gün | 0/90 | 6/90 | 30/90 | 55/90 |
| 50 gün | 1/90 | 9/90 | 22/90 | 57/90 |
| 100 gün | 1/90 | 6/90 | 14/90 | 52/90 |
| 200 gün | 0/90 | 4/89 | 8/90 | 30/90 |

Medyan derinlik: 2 R⊕ için 114 ppm, 3 R⊕ 257, 4 R⊕ 457, 6 R⊕ 1029 ppm (yıldızların çoğu 1–3 R☉). Sinyalin bulunup ölçütlerde elendiği 80 denemede nedenler: SNR < 1,5 × null 69, olay kontrolü 11, SNR < 10 6.

Geri bulma, olay başına beklenen SNR'a göre (enjeksiyonsuz eğrinin bin gürültüsü, kırmızı gürültü β'sı ve olaydaki 0,02 günlük bin sayısıyla):

| Olay başına SNR | Gözlenebilir | Bulundu | Bulundu ama elendi |
| --- | --- | --- | --- |
| < 3 | 726 | 0 | 0 |
| 3–5 | 217 | 10 | 4 |
| 5–7 | 119 | 34 | 18 |
| 7–10 | 137 | 80 | 28 |
| 10–20 | 151 | 104 | 20 |
| ≥ 20 | 89 | 67 | 10 |

Yorum:

- Tamlığı belirleyen, katlanmış SNR değil, tek olayın SNR'ıdır. Uzun arama periyodu, tek başına SNR ≥ 5 olan olay çiftlerinden kurar. 25 günde 30'dan fazla geçişi olan ama tek tek zayıf bir gezegen, katlanarak kolayca görülebilecekken bu arama tarafından tasarım gereği kaçırılır. Kısa ve orta periyotlarda çok geçişli sinyaller için katlamalı bir arama (BLS/TLS) gerekir.
- 30 yıldızın 6'sında bin gürültüsü 1400–10.000 ppm (değişken yıldızlar ve TIC 141026959'daki tutulan çift). Bu yıldızlarda hiçbir hücrede enjeksiyon bulunmadı. Arama yıldız değişkenliğini modellemiyor.
- Olay başına SNR ≥ 20 olduğunda bile denemelerin %25'i kaçıyor ya da eleniyor; çoğu null ölçütüyle.
- Sonuç: Bu taramada aday çıkmaması, 25–100 günlük 6 R⊕ gezegenleri bu yıldızlarda kabaca %60 olasılıkla, 2–3 R⊕ gezegenleri ise neredeyse hiç dışlamaz. 30 yıldız, 3 deneme ve tekdüze epoch ile bu oranların belirsizliği hücre başına yaklaşık ±%10'dur.

**Gaia DR3 RUWE** (`prepare-gaia-ruwe.py`, [data/external/gaia-ruwe.json](../data/external/gaia-ruwe.json)). TIC v8, Gaia DR2 kimliklerini taşır. Bunlar `gaiadr3.dr2_neighbourhood` tablosuyla DR3'e eşlendi (en yakın açısal uzaklık, sonra en küçük parlaklık farkı) ve RUWE `gaiadr3.gaia_source`'tan okundu. 557 yıldızın 552'sinde RUWE var.

TESS kıyas kümesinde RUWE > 1,4 olan yıldız oranı: CP'lerde 15/250 (%6), FP'lerde 62/246 (%25). Gaia `non_single_star` bayrağı 37 hedefte var; 36'sı FP.

| Özellikler | Sabit bölme AUC (%95) | Duyarlılık / YPO | 5 katlı CV AUC (20 tekrar) |
| --- | --- | --- | --- |
| + yıldız (4.5) | 0,847 (0,81–0,88) | 0,770 / 0,285 | 0,863 ± 0,003 |
| + yıldız + Gaia (log RUWE, non_single_star) | 0,888 (0,85–0,92) | 0,755 / 0,195 | 0,906 ± 0,003 |
| Hepsi + Gaia | 0,887 (0,85–0,92) | 0,815 / 0,175 | 0,911 ± 0,003 |

Tek başına AUC: log RUWE 0,609, non_single_star 0,571. Gaia, modelin YPO'sunu sabit bölmede 0,265'ten 0,175'e düşürdü. Bu da kısmen döngüseldir: TFOPWG, RUWE'yi ve Gaia çift yıldız çözümlerini de kullanır.

**TESS tutulan çift kataloğu** (Prša ve diğerleri 2022, sektör 1–26, 4584 satır, 4578 yıldız; MAST HLSP `tess-ebs`, [data/external/checks.json](../data/external/checks.json)). VizieR bu ortamdan çalışmadı (CDS "sayfa kullanılamıyor" yanıtı verdi); katalog MAST indirme API'siyle alındı.

- TESS kıyas kümesi: CP'lerin 13/250'si, FP'lerin 21/250'si katalogda. Katalog yalnızca 26 sektörü ve kendi seçimini kapsıyor; ayrıca bazı gezegen barındıran yıldızları da içeriyor. Tek başına ayırıcı değil, bu yüzden modele eklenmedi.
- Bilinen 30 gezegenin 3'ü katalogda.
- Kör taramadaki 30 yıldızın hiçbiri katalogda değil. TIC 141026959 da yok: 53 günlük, 4.6'da tutulan çift olarak yorumlanan sinyal katalogda değil. RUWE'si 1,05. Tutulan çift yorumu, olay derinliklerinden (%1,4–5,6) ve 2,68 R☉'lik yıldızda ~45 R⊕'lik karşılık gelen yarıçaptan gelir; katalogda olmaması bu yorumu doğrulamaz ama çürütmez de. Katalog 26 sektörle sınırlı ve uzun periyotlu tutulan çiftleri eksik içerir.
- Kör taramadaki yıldızlardan 7'sinde RUWE > 1,4. Bunlardan biri TIC 40802388 (RUWE 5,9): elle reddedilen 143,7 günlük sinyalin yıldızı. Çözülmemiş bir eş, derinlikleri tutmayan olayları açıklayabilir, ama bu bir çıkarımdır, ölçüm değil.

**Tek komutla yeniden üretim** (`reproduce.js`). 4.3–4.7 ölçümleri `node reproduce.js` ile yeniden üretilir:

- `--stage prepare`: Ağ gerektirir; örneklem listelerini ve önbelleği oluşturur. Çıktısı varsa atlanır, çünkü yeniden çalıştırmak yeni TESS sektörlerini alıp örneklemi değiştirebilir (`--force` ile zorlanır).
- `--stage analysis` (varsayılan): Önbellekten, çevrimdışı çalışır.
- `--list`, `--only adım1,adım2`, `--dry-run` seçenekleri vardır.
- Çalıştırma sonunda `data/reproduce-log.json` dosyasına commit, süreler ve her çıktının SHA-256 özeti yazılır.
- Analiz aşaması bu ortamda baştan sona çalıştırıldı (yaklaşık 10 dakika; enjeksiyon ve tamlık denemeleri önbellekten). 12 çıktının 11'i birebir aynı çıktı; `evaluate-tess.js` yalnızca zaman damgasında farklı. Kısa null testi önce `.cache/tess` içindeki bütün eğrileri okuyordu ve önbellek büyüdükçe örneklemi değişiyordu (69 → 464 eğri). Eğri listesi artık `data/null-test/short-curves.json` dosyasında sabit.

Ortak kod `long-search.py` içine taşındı: sektör yükleme (`load_sectors`) ve yoğunluk önseli (`density_prior`). Kayıtlı aday ölçütleri `duo-search.py` içindeki `criteria` fonksiyonunda; tamlık testi de bunu kullanır. Bu düzenleme sonuçları değiştirmedi (`duo-search` ve `real-long` çıktıları birebir aynı). Atıf bilgileri `CITATION.cff` ve `.zenodo.json` dosyalarındadır.

### OrbitScope 4.6: önceden kayıtlı kör tarama

Yöntem, hedef seçimi ve aday ölçütleri [preregistration-duo.md](preregistration-duo.md) dosyasında aramadan önce yazıldı ve commit'lendi (`11dfbfd`). Kurallar:

- **Hedefler:** Güney sürekli gözlem bölgesinde (ekliptik enlemi ≤ −80°) Tmag 8–10,5 aralığındaki cüce yıldızlar. TOI'si veya bilinen gezegeni olanlar çıkarıldı; ilk 500 kayıttan 7 yıldız. En az 15 TESS-SPOC FFI sektörü olan ilk 30 yıldız alındı (31–35 sektör).
- **Arama:** 10–300 gün, 3 sinyal, yıldıza özgü null ve olay kontrolü açık.
- **Aday ölçütleri:** SNR ≥ 10; SNR ≥ 1,5 × null; en az iki olay; olay kontrolü temiz; derinlik ≤ %3.

| Çalıştırma | Sinyal | Aday | Reddedilen |
| --- | --- | --- | --- |
| İlk çalıştırma (kayıtlı kod) | 51 | 4 | 47 |
| Boşluk kontrolü düzeltildikten sonra | 51 | 1 | 50 |

Düzeltmeden sonra ret nedenleri (bir sinyalin birden çok nedeni olabilir): SNR < 1,5 × null 43, SNR < 10 25, olay kontrolü 33.

İlk çalıştırmadaki 4 adayın sonradan yapılan incelemesi:

| TIC | P (gün) | SNR | Bulgu |
| --- | --- | --- | --- |
| 141026959 | 53,13 | 203,5 | 17 olay, olay derinlikleri %1,4–5,6. Yıldız yarıçapı 2,68 R☉, karşılık gelen yarıçap yaklaşık 45 R⊕ (~4 R_J). Neredeyse kesin olarak tutulan çift. %3 derinlik ölçütünü, kutu modelinin 23 saatlik ortalama derinliği (%2,4) sayesinde geçti. |
| 40802388 | 143,74 | 12,8 | Öngörülen 4 olaydan 2'sinde düşüş yok (−82 ± 42 ve 74 ± 46 ppm). Düşüş görülen iki olay da birbirini tutmuyor (3607 ± 53 ve 1527 ± 63 ppm). Periyodik bir sinyalle tutarsız. |
| 294979328 | 217,10 | 11,0 | Öngörülen 4 olaydan 2'sinde düşüş yok. Belirgin tek olay 1632 ppm. Pratikte tek olaylı. |
| 40897656 | 295,55 | 11,5 | İki olay (1299 ± 112 ve 759 ± 92 ppm). İkisi de, saçılan ışık nedeniyle kalite bayraklı yaklaşık 1 günlük bir aralığın hemen sonrasındaki ilk geçerli ölçümlerde. Olaydan önceki gün arka plan, olay anındakinin 1,3 (sektör 37) ve 4,2 katı (sektör 69) ve düşüyor. TESSCut açıklık akısında da olay çevresinde %6 ve %35'lik eğilimler var. Sistematik. |

Dördü için de ExoFOP'ta TOI, CTOI veya takip kaydı yok. TESS tutulan çift kataloğu (Prša ve diğerleri 2022) 4.7'de kontrol edildi: dördü de katalogda yok (bkz. 4.7).

Sonuç: Bu taramada gezegen adayı yok. Kayıtlı ölçütlerden geçen dört sinyalin üçü sistematik veya periyodik olmayan sinyallerdi, biri tutulan çift. Bu sonuç arama yönteminin iki zayıflığını gösterdi:

- Boşluk kontrolü, kalite bayraklı boşlukları görmüyordu. Düzeltildi.
- Arama, öngörülen olaylarda düşüş olmamasını cezalandırmıyordu. Olay başına derinlik testi eklendi, ama bilinen gezegenlerde zayıf ayırdığı için eleme ölçütü yapılmadı. 4.7'de eksik olay vetosu eklendi.

Bu tarama bir yöntem denemesidir. 30 yıldızda aday çıkmaması, bu yıldızlarda gezegen olmadığını göstermez.

### OrbitScope 4.5: çoklu sinyal, olay kontrolü, tüm sektörler ve FP özellikleri

**Sırayla çoklu sinyal arama.** Uzun periyot araması bulduğu sinyali maskeleyip aramayı tekrarlayabilir (`maxSignals`, kampanyada 3). Bilinen 30 gezegenlik testte (ilk 14 sektör, kör):

| Ölçüt | Tek sinyal | 3 sinyal |
| --- | --- | --- |
| Doğru periyot | 10/30 | 13/30 |
| Gerçek periyot alias sıralamasında 1. | 11/30 | 14/30 |

13/30, diğer gezegenlerin elle maskelendiği üst sınıra eşittir. Bedeli: 2. sıradaki 21 sinyalin 7'si, 3. sıradaki 16 sinyalin 4'ü bilinen bir gezegene karşılık gelir. Gerisi büyük olasılıkla sistematik veya gürültüdür (SNR çoğunlukla 7–12).

**Yıldıza özgü null ve olay düzeyinde sistematik kontrolü.** Uzun arama ters çevrilmiş eğride de çalıştırılır (`nullTest`). `event-systematics.py`, her olay için SPOC ışık eğrisindeki MOM_CENTR sütunlarını kullanır. Bir olayı şu durumlarda işaretler: centroid hareketi derinliğin yarısından fazlasını açıklıyorsa, olay veri boşluğuna 0,5 günden yakınsa, ölçümlerin çoğu kalite bayraklıysa veya trend giderildikten sonra derinlik kalmıyorsa. Olaylarının yarısı işaretlenen sinyal "sistematik şüphesi" alır.

Bilinen 30 gezegen testindeki 62 sinyal (kör, 3 sinyal) üzerinde. "Bilinen gezegene karşılık gelen", periyodun sistemdeki bir gezegenin 1/2, 1, 2 veya 3 katıyla %1 içinde eşleşmesidir; epoch kontrol edilmez.

| Filtre | Bilinen gezegene karşılık gelen (26) | Karşılık gelmeyen (36) |
| --- | --- | --- |
| Filtre yok | 26 | 36 |
| SNR > 1,5 × null | 20 | 11 |
| Olay kontrolü temiz | 22 | 11 |
| İkisi birlikte | 19 | 6 |

İşaret nedenleri (olay sayısı): veri boşluğuna yakınlık 46, centroid ve boşluk 11, derinlik yok 7, centroid 4, boşluk ve derinlik yok 3, boşluk ve kalite 3, kalite 1. Bilinen gezegenlerle eşleşen sinyallerden 4'ü işaretlendi: GJ 143 b, Kepler-1515 b (iki sinyal; epoch'u tutmayan başka olay çiftleri) ve TOI-1338 b. GJ 143'te null SNR 44,1'dir; buradaki 45 SNR'lık sahte çift null filtresiyle elenir. Bu oranlar 62 sinyalden gelir ve kalibre edilmiş değildir.

Boşluk kontrolü önce yalnızca TIME sütununa bakıyordu. Kalite bayraklı ölçümlerin (örneğin saçılan ışık) zamanı vardır ama akısı yoktur; bu yüzden bu boşluklar görülmüyordu. Ön kayıtlı aramada bu hata bulundu ve düzeltildi (aşağıya bakın). Tablo düzeltilmiş sürümle hesaplandı. Düzeltmeden önce işaretlenen sinyaller 1/26 ve 19/36 idi.

Her olayın derinlik hatası da raporlanır. Bütün olayların aynı derinlikte olup olmadığı χ² ile test edilir ve ortalamanın 3σ altında kalan "eksik" olaylar sayılır. Bu test zayıf ayırır: "eksik olay ≤ 1" eşiği bilinenlerin 25/26'sını tutar, diğerlerinin yalnız 7/36'sını eler. Kırmızı gürültü yüzünden gerçek gezegenlerde de χ²/sd büyük çıkabilir (HD 95338 b'de 25,7). Test eleme için değil, bilgi için gösterilir.

**Tüm sektörler ve TESS-SPOC FFI ışık eğrileri** (`prepare-real-long-all.js`). Aynı 30 hedefte MAST'ın listelediği bütün sektörler kullanıldı: 2 dakikalık SPOC eğrisi varsa o, yoksa TESS-SPOC FFI eğrisi (HLSP, Caldwell ve diğerleri 2020). Dosyalar `mast.stsci.edu` indirme API'siyle alınır.

| Durum | İlk 14 sektör | Tüm sektörler |
| --- | --- | --- |
| Kör, doğru periyot (1. sinyal) | 10/30 | 12/30 |
| Kör, 3 sinyalden birinde | 13/30 | 15/30 |
| Kardeşler maskelendi | 13/30 | 15/30 |

Kazanç iki hedeften gelir ve ikisinde de görünen geçiş sayısı arttı: KOI-319 b (46,1 gün; 3 → 7 geçiş) ve TIC 245076932 b (21,6 gün; 2 → 5). Geçiş sayısı artmayan hedeflerde sonuç değişmedi. Yani kazanç kapsamdan geliyor, gürültüden değil. 100–300 gün aralığında sonuç hâlâ 0/3. Bu hedeflerin çoğu Kepler alanında, TESS'te az sektörü var.

**Yanlış pozitif özellikleri** (`prepare-tic-params.js`, `fp-features.py`, [data/tess-benchmark/fp-features.json](../data/tess-benchmark/fp-features.json)). Mevcut altı özellik zaten tek/çift ve ikincil tutulma testlerini içeriyordu. Eklenen özellikler:

- ModShift MS1–MS6
- geçiş şekli: iç yarıdaki derinliğin tüm geçiş derinliğine oranı
- log derinlik
- TIC v8 yarıçapından hesaplanan gezegen yarıçapı
- TIC kontaminasyon oranı
- Tmag

Gaia RUWE 4.7'de eklendi. Model L2 düzenlemeli lojistik regresyondur.

| Özellikler | Sabit bölme AUC (%95) | Duyarlılık / YPO | 5 katlı CV AUC (20 tekrar) |
| --- | --- | --- | --- |
| Mevcut 6 | 0,700 (0,65–0,75) | 0,465 / 0,230 | 0,670 ± 0,006 |
| + ModShift | 0,676 (0,62–0,73) | 0,535 / 0,295 | 0,674 ± 0,008 |
| + şekil ve derinlik | 0,685 (0,63–0,73) | 0,505 / 0,215 | 0,696 ± 0,006 |
| + yıldız (yarıçap, kontaminasyon, Tmag) | 0,847 (0,81–0,88) | 0,770 / 0,285 | 0,863 ± 0,003 |
| Hepsi | 0,845 (0,81–0,88) | 0,770 / 0,265 | 0,870 ± 0,004 |

Tek başına CV AUC: kontaminasyon 0,758, gezegen yarıçapı 0,739, Tmag 0,602, derinlik 0,565, şekil 0,544, MS4–MS6 0,558. Medyan kontaminasyon CP'lerde 0,0095, FP'lerde 0,097. Medyan gezegen yarıçapı CP'lerde 3,6 R⊕, FP'lerde 10,4 R⊕. Kontaminasyon değeri FP'lerin 65'inde, CP'lerin 6'sında eksik. Eksik değerleri çıkarınca (427 hedef) AUC 0,638'den 0,856'ya çıkıyor; etki eksiklikten gelmiyor.

Yorum ve sınırlar:

- Işık eğrisi özelliklerinin hiçbiri (ModShift dahil) sabit bölmede anlamlı katkı vermedi. Katkının neredeyse tamamı yıldız ve katalog bilgisinden geliyor.
- Bu kısmen döngüseldir: TFOPWG, etiket verirken kontaminasyona ve olası yarıçapa zaten bakıyor. Yüksek AUC, etiketlerin bu bilgilerle verildiğini de yansıtır.
- Etiketler gezegen olasılığı değildir.
- Bu model uygulamada otomatik karar için kullanılmıyor.

### OrbitScope 4.4: gerçek gezegenler, daha büyük TESS kümesi ve pi Men

**Bilinen uzun periyotlu gezegenlerde kör arama** (`prepare-real-long.js`, `real-long.py`, [data/real-long](../data/real-long/)). NASA Exoplanet Archive `pscomppars` tablosundan geçiş yapan, P = 20–300 gün, derinliği %0,1'den büyük, Tmag < 12 olan doğrulanmış gezegenler seçildi. Her yıldızdan bir gezegen alındı. İlk 14 SPOC sektöründe en az iki geçişi bulunan ilk 30 hedef kullanıldı. Efemeris yalnızca seçimde ve puanlamada kullanılır, aramaya verilmez. Arşivdeki yıldız yoğunluğu yalnızca alias sıralamasına girer (0,01–50 g/cm³ dışındaki değerler yok sayılır; Kepler-1731 için arşiv 102,9 veriyor). Doğru sayılma koşulu: periyot %1 içinde ve epoch farkı max(0,5 gün, arşiv periyot hatasının yayılımının 3σ'sı) içinde.

| Durum | Doğru periyot | Diğer gezegen | 1. sırada | Alias listesinde |
| --- | --- | --- | --- | --- |
| Kör (hiçbir şey maskelenmedi) | 10/30 | 4/30 | 11/30 | 12/30 |
| Sistemdeki diğer gezegenler maskelendi | 13/30 | — | 14/30 | 16/30 |

Kardeşler maskelendiğinde periyoda göre doğru / 1. sırada: 20–40 gün 10/17 ve 11/17, 40–100 gün 3/10 ve 3/10, 100–300 gün 0/3 ve 0/3. Başarısızlıkların nedenleri:

- Hiç aday yok (5): Kepler alanındaki Tmag 11,6–11,9 yıldızlarda %0,12–0,18 derinlikler TESS'te tespit sınırının altındadır.
- Daha güçlü başka sinyal (4 kör durumda): kısa periyotlu kardeş gezegen bulunur (HD 191939 b, HIP 9618 b, KOI-94 d, TOI-1246 d). Arama "en güçlü iki olaylı sinyal"i raporlar.
- TOI-1338 b çift yıldız çevresindedir. Arama 14,6 günlük tutulan çifti bulur, yani bu doğru davranıştır.
- Yanlış eşleşme: GJ 143 b (Tmag ≈ 6,7) için en güçlü çift 289,6 günlük sistematik bir olay çiftidir (SNR 48,5). Parlak yıldızlarda sistematikler baskın olabilir (aşağıdaki pi Men incelemesine bakın).
- Kepler-1515 b: bulunan 213,34 gün gerçek 214,31 güne %0,5 yakındır ama epoch 24 gün farklıdır, yani başka bir olay çiftidir. Puanlama bunu doğru saymaz.
- Kepler-1656 b: arşiv efemerisinin TESS zamanındaki belirsizliği yaklaşık 1,5 gündür. Bulunan epoch 1,26 gün farklıdır. Puanlama bunu doğru sayar, ancak geçişlerin veride olduğu varsayımı da bu belirsizliği taşır.

Bu küçük bir örneklemdir (30 hedef, %95 aralığı geniş). Seçim; parlaklık, derinlik ve alfabetik sıraya bağlıdır ve TESS ile keşfedilmiş gezegenleri içerir. Enjeksiyon sonuçlarıyla aynı eğilimi gösterir: 40 günün üstünde geri bulma hızla düşer.

**TESS kümesi 250'den 500 hedefe** (`TESS_BENCH_PER_CLASS=250`; 100 geliştirme, 400 test). Bu deney TFOPWG etiketlerini (CP ve FP) sınıflandırır. Bir gezegen olasılığı ölçmez.

| Yöntem | Duyarlılık (%95 aralığı) | Yanlış pozitif oranı (%95 aralığı) | Kesinlik |
| --- | --- | --- | --- |
| Kurallar | 0,46 (0,39–0,53) | 0,345 (0,28–0,41) | 0,57 |
| Kurallar ve SNR ≥ 1,5 × null | 0,45 (0,38–0,52) | 0,335 (0,27–0,40) | 0,57 |
| Lojistik model | 0,425 (0,36–0,49) | 0,225 (0,17–0,29) | 0,65 |
| Lojistik model ve log(SNR/null) | 0,42 (0,35–0,49) | 0,22 (0,17–0,28) | 0,66 |

Periyot geri bulma 167/400. Null oranı CP ve FP ayrımına katkı vermez. Test kümesinde medyan SNR/null oranı CP'lerde 2,19, FP'lerde 2,36'dır. Oranı 1,5'in üstünde olanlar CP'lerde %69, FP'lerde %76'dır. FP etiketlerinin bir kısmı gerçek astrofiziksel sinyallerdir (tutulan çiftler ve yakın komşulardaki çiftler), bu yüzden null düzeyinin üstünde kalır. Null oranı yalnızca periyodun güvenilirliğini ayırır. 1,5 kat eşiği doğru periyotların 147/167'sini (%88) tutar, yanlışların 91/233'ünü (%39) eler; 200 hedefteki sonuçla tutarlıdır. 100 geliştirme hedefiyle model, kurallardan daha düşük yanlış pozitif oranı verir; aralıklar yalnızca az örtüşür. 4.2'deki 50 hedefle eğitilen modelin %86/%49 sonucu kararsızdı. ModShift özellikleri bu kümeye eklenmedi: hedef başına piksel ve MCMC olmayan ek hesap gerektiriyor ve henüz ölçülmedi.

**pi Mensae null tespitinin piksel incelemesi** (`pimen-pixels.py`, [data/pimen/sector4.json](../data/pimen/sector4.json)). Kısa periyot null testindeki en büyük değer (SNR 20,1, sektör 4, P = 9,087 gün) tek bir olaydan gelir. Üç olaydan 1421,42 BTJD'deki 2059 ppm'dir. Diğer ikisi 94 ve 220 ppm'dir. Bu olay, sektör 4'teki cihaz kesintisinden (1418,49–1421,21 BTJD) 0,21 gün sonradır. PDCSAP akısı yeniden başlamadan sonraki 0,15 günde yaklaşık 6000 ppm yükselir ve yaklaşık 1 günde söner.

Hedef piksel dosyasındaki bulgular:

- En parlak piksel 1,11 × 10⁵ e⁻/s'dir. 10 piksel 10⁵ e⁻/s'nin üstündedir, yani yıldız doymuştur. Diyafram 8 sütun × 8 satır, 43 pikseldir.
- Kesinti sonrası 1,2 günde diyafram akısı ile centroid ve POS_CORR arasındaki korelasyon r = 0,77–0,80'dir. Centroid 0,4–0,5 piksel kayar.
- Fark görüntüsü diyafram içinde +37,7k ve −36,1k e⁻/s'lik bir dipoldür. Bu, gerçek bir parlaklık değişimi değil, PSF kaymasıdır.

Sonuç: bu null tespiti, cihaz yeniden başladıktan sonraki ısıl ve yönelim oturmasının doymuş bir yıldızda yarattığı sistematiktir. Yıldız kaynaklı değildir.

Kesintiden sonra 1 gün maskelemek bu eğrinin null SNR'ını 20,1'den 8,2'ye indirir. Ancak 69 eğrinin tamamında aynı maske en büyük değeri yalnızca 20,1'den 18,0'a indirdi; bu kez en büyük değer bir Kepler eğrisinden (KIC 7947631) geldi. %10 eşiği 9,7'den 8,8'e indi. Bu yüzden maske varsayılan yapılmadı. Yıldıza özgü null SNR, bu tür sistematikleri sabit bir maskeden daha genel yakalar.

### OrbitScope 4.3: kırmızı gürültü, yıldıza özgü null ve alias sıralaması

**Kısa periyotta β.** Kısa periyot araması da artık SNR'ı her kutu süresinde ölçülen kırmızı gürültü katsayısıyla (β, Pont ve diğerleri 2006) böler. β, kutu ortalamalarının saçılımının beyaz gürültü beklentisine oranıdır ve en az 1'dir. Ters çevrilmiş 69 eğride null SNR:

| Arama | Medyan | %10 eşiği | En büyük |
| --- | --- | --- | --- |
| 4.2 (beyaz gürültü SNR) | 6,9 | 17,4 | 59,9 |
| 4.3 (β ölçekli SNR) | 6,1 | 9,7 | 20,1 |

Sentetik testte kayıp yok (27 gün 37/37, 360 gün 30/30). TESS 3.0 test kümesinde periyot geri bulma 85 → 89/200. Kural tabanlı eleme: duyarlılık %52 → %48, yanlış pozitif oranı %35 → %32 (%95 aralıkları sırasıyla %38–58 ve %24–42; fark bu örneklemde anlamlı değil). 3.0 lojistik modeli %86/%49'dan %39/%25'e oynadı. Model aramadaki küçük değişikliklere bu kadar duyarlıysa kararlı değildir.

**Yıldıza özgü null SNR.** Her aramada eğri ters çevrilir (>5σ yukarı noktalar kırpılır) ve aynı arama tekrar çalıştırılır. Sonuç penceresi tespit SNR'ının bu null değerine oranını gösterir. TESS test kümesinde oran eşiğinin etkisi:

| Filtre | Kalan hedef | Kalan doğru periyot (89) | Kalan yanlış periyot (111) |
| --- | --- | --- | --- |
| SNR > 1 × null | 182 | 86 | 96 |
| SNR > 1,5 × null | 148 | 79 | 69 |
| SNR > 2 × null | 104 | 63 | 41 |
| SNR > 3 × null | 67 | 45 | 22 |

1,5 kat eşiği doğru periyotların %89'unu tutarken yanlış periyotların %38'ini eler. Arayüz bu eşiğin altında uyarı gösterir. Bu bir yanlış alarm olasılığı değildir: tek bir ters çevrilmiş gerçekleme yalnızca kabaca bir ölçektir.

**Duo-transit alias ağırlıkları.** İki olaylı tespitte her Δ/n periyodu için olay süresi ölçülür. Ağırlık, bu sürenin yıldız yoğunluğu önseli (log-normal), b ~ U(0, 1), e = 0,6u² ve düzgün ω ile üretilen süre dağılımındaki olabilirliği ile P^α önselinin çarpımıdır (varsayılan α = −5/3).

| Deney | Doğru periyot (4.2) | Ağırlıkça 1. sırada | İlk 3'te | Alias listesinde |
| --- | --- | --- | --- | --- |
| Uzun periyot enjeksiyonu (973) | 192 | 211 | 246 | 309 |
| Ek hedef deneyi (190) | 20 | 33 | 40 | 76 |

Uzun periyot deneyinde periyoda göre (1. sıra / ilk 3 / listede): 14 gün 146/146/146, 30 gün 63/89/101, 60 gün 2/3/39, 100 gün 0/8/21.

Dürüst yorum: etki küçüktür ve neredeyse tamamen kısa periyotlardan gelir. Sıralama α = 0, −2/3 ve −5/3 için aynı çıktı. Bilinmeyen b ile süre olabilirliği zaten P arttıkça azalıyor, bu yüzden ağırlıklandırma pratikte "izin verilen en kısa alias" seçimine indirgeniyor. 60 ve 100 günlük gerçek periyotlar neredeyse hiç 1. sıraya çıkmaz. Ağırlıklar olasılık değil, sıralamadır. Yalnızca en büyük ağırlık 2/N'yi aşınca `informative` işaretlenir.

### OrbitScope 4.2: yöntem düzeltmeleri ve yeniden ölçüm

4.2'de arama kodu değişti. Önceki deneylerin hepsi aynı veri ve tohum değerleriyle yeniden çalıştırıldı. Eski ayarlarla tekrar çalıştırılan deneyler önceki sonuçları birebir verdi: 159/973 ve 13/189.

| Değişiklik | Neden |
| --- | --- |
| Kısa periyot araması Ofir (2014) frekans ızgarası kullanır | Eski 1200 adımlı eşit aralıklı ızgara, uzun taban çizgilerinde gerçek tepeyi atlıyordu. Sonuç P/2, 2P veya P/3 olabiliyordu. |
| Harmonik denetimi (P/3, P/2, 2P, 3P ve faz j/k derinlik testi) | Yanlış harmonik seçimini azaltır. |
| Ölçümler 10 dakikalık kadansa ortalanır | 2 dakikalık TESS verisinde arama yaklaşık 10 kat hızlanır. Bilgi kaybı olmaz. |
| Seyreltme, nokta atmak yerine grup ortalaması alır | Önceki `i % k` seyreltmesi 2 dakikalık veride ölçümlerin %55–75'ini atıyordu. SNR yaklaşık √k azalıyordu. |
| Biweight trend giderme (kısa: 1 gün, uzun: 2 gün pencere) | Önceki kısa periyot penceresi en az 4,5 gündü. Uzun periyot araması yalnızca medyana bölüyordu. |
| Uzun periyotta kırmızı gürültü katsayısı β | SNR, her kutu süresinde ölçülen β ile ölçeklenir (Pont ve diğerleri, 2006). |
| İki olaylı (duo) adaylarda alias listesi | Kapsamla dışlanamayan bütün Δ/n periyotları raporlanır. |
| Kutu süresine fiziksel üst sınır | Güneş benzeri merkezi geçiş süresinin 3 katı. Dönme artıklarının uzun kutularla yakalanmasını önler. |

**Sentetik kısa periyot testi.** `compare-search.js`; 30 dakikalık kadans, 300 ppm beyaz gürültü ve 80 ppm, 4,7 günlük dönme, 200–800 ppm derinlik, P = 1–15 gün. İki arama aynı enjeksiyonları ve 4.2 trend gidermesini kullanır; fark yalnızca arama kodundandır.

| Taban çizgisi | 4.1 araması | 4.2 araması |
| --- | --- | --- |
| 27 gün | 34/40 | 37/40 |
| 360 gün | 22/30 (6 harmonik) | 30/30 |
| 1400 gün | 10/16 (4 harmonik) | 16/16 |

Kepler boyutunda bir eğride (67.000 nokta, 1400 gün) 4.2 araması yaklaşık 11 saniye sürer. Hesap bütçesi aşıldığında ızgara seyrekleşir ve sonuç `grid.undersampled` ile işaretlenir.

**Gerçek TESS eğrileri.**

| Deney | Önce | 4.2 |
| --- | --- | --- |
| TESS 3.0 test kümesi, periyot geri bulma | 72/200 | 85/200 |
| TESS 3.0, kural tabanlı eleme duyarlılığı / yanlış pozitif oranı | %41 / %27 | %52 / %35 |
| Uzun periyot, doğru periyot | 159/973 | 192/973 |
| Uzun periyot, gerçek periyot alias listesinde | — | 309/973 |
| Ek hedef deneyi, doğru periyot | 13/189 | 20/190 |
| Ek hedef deneyi, gerçek periyot alias listesinde | — | 76/190 |

Kural tabanlı elemede duyarlılık ve yanlış pozitif oranı birlikte arttı. Bu bir iyileşme değil, bir ödünleşimdir. Arama, yanlış pozitif TOI'lerdeki gerçek tutulmaları da daha sık buluyor. 3.0 lojistik modeli yalnızca 50 geliştirme hedefiyle eğitilir. Yeni tespitlerle bu modelin eşiği neredeyse her hedefi işaretledi: duyarlılık %86, yanlış pozitif oranı %49. Bu sonuç modelin daha iyi olduğunu göstermez.

**Trend giderme hipotezi büyük ölçüde çürüdü.** Ek hedef deneyinde doğru periyot sayısı şöyle değişti (eski 13):

| Varyant | Doğru periyot |
| --- | --- |
| Yalnızca trend giderme | 13 |
| Yalnızca kırmızı gürültü | 13 |
| Trend giderme ve kırmızı gürültü birlikte | 14 |
| Yalnızca ortalamalı seyreltme | 15 |
| Üçü birlikte | 20 |

Asıl kazanç, nokta atan seyreltmenin kaldırılmasından geldi. Düşük geri bulmanın başlıca kalan nedenleri şunlardır:

1. Gürültülü yıldızlar. Örneğin TIC 389371332'nin 6 dakikalık saçılımı yaklaşık 4000 ppm'dir. Bu yıldızda 1000 ppm'lik tek geçişin SNR'ı yaklaşık 1,6'dır.
2. İki olaylı tespitlerde periyot dejenereliği. 60 gün deneyinde yanlış raporlanan periyotların çoğu 180 veya 240 gündü, yani 60'ın katları. İki olay arasındaki Δ için Δ/n periyotlarının hepsi veriyle uyumludur. 60 ve 100 gün sonuçlarının monoton olmamasının nedeni budur. Bu nedenle "alias listesinde" ölçütü ayrıca raporlanır.

**Null testleri** (`null-test.py`, `null-test-short.js`). Ters çevrilmiş ve sektörleri zamanda kaydırılmış gerçek eğrilerde en yüksek SNR ölçüldü. Bilinen geçişler maskelendi.

| Arama | Gerçekleme | Medyan | %10 eşiği | En büyük |
| --- | --- | --- | --- | --- |
| Kısa periyot (beyaz gürültü SNR) | 69 eğri | 6,9 | 17,4 | 59,9 |
| Uzun periyot (β ölçekli SNR) | 10 yıldız, 210 gerçekleme | — | 9,4 | 33,3 |

Null SNR yıldıza güçlü biçimde bağlıdır. TIC 261136679 ters çevrilmiş veride bile uzun periyotta SNR 28,9, kısa periyotta 59,9 üretir. Bu yıldız pi Mensae'dir (HD 39091, V ≈ 5,7). Çok parlak yıldızlarda fotometri sistematikleri daha belirgin olabilir. Ancak bu nedenin bu yıldız için doğrulanması piksel düzeyinde inceleme gerektirir. Bu yıldızda bu düzeyin altındaki bir aday sistematik kaynaklı olabilir. Sabit bir SNR eşiği yanlış alarm olasılığı yerine geçmez. Ayrıntılar [data/null-test](../data/null-test/) dizinindedir.

### OrbitScope 4.0

İki yıldızın yedi SPOC sektöründe 2.400 enjeksiyon yapıldı. Bunların 973'ünde en az iki geçiş gözlenebilirdi. Doğru periyot 159 denemede geri bulundu.

| Periyot | Geri bulunan / tüm denemeler |
| --- | --- |
| 14 gün | 118 / 400 |
| 30 gün | 31 / 400 |
| 60 gün | 2 / 400 |
| 100 gün | 8 / 400 |
| 200 ve 280 gün | Her biri 0 / 400 |

280 günlük denemelerde iki geçiş gözlenemedi. Aynı iki yıldız tekrar kullanıldığı için sonuçlar tüm TESS yıldızlarının bulunabilirliğini temsil etmez. Otomatik kampanyada TIC 88863718 için altı sektör listelendi, dördünde SPOC eğrisi kullanılabildi. Katalogda bilinen hedef inceleme sırasından çıkarıldı. Yeni bir gezegen doğrulanmadı.

Kaynaklar, deneme sonuçları ve kampanyalar [data/long-benchmark](../data/long-benchmark/) dizinindedir.

### OrbitScope 3.0

250 farklı TIC'in 50'si geliştirme, 200'ü test için ayrıldı. Test kümesinde 100 doğrulanmış ve 100 yanlış pozitif TOI vardı. Periyot geri bulma 72 / 200 oldu. Sınıf tahmini ve doğru periyodu bulma ayrı ölçümlerdir.

| Yöntem | Duyarlılık | Yanlış pozitif oranı |
| --- | --- | --- |
| Önceki kurallar | %41 | %28 |
| Ek tutarlılık kuralları | %41 | %27 |
| Lojistik model | %32 | %30 |

Lojistik model otomatik elemede kullanılmaz. Seçki kısa periyot ve belirli derinliklerle sınırlıdır. [Deney dosyaları](../data/tess-benchmark/) yöntem ayrıntılarını, kaynakları ve sonuçları içerir.

### Önceki doğrulamalar

OrbitScope 2.0'ın küçük Kepler kör testinde 12 örneğin 12 periyodu geri bulundu. Ön elemede TP 3, FP 2, TN 4 ve FN 3 elde edildi. Duyarlılığın %95 Wilson aralığı yaklaşık %19–81 idi. Örneklem yüksek sinyalli kısa periyotlu hedeflerden oluşuyordu.

## Deneyleri yeniden çalıştırma

Bilimsel Python ortamını [kurulum bölümüne](../README.md#yerelde-çalıştırma) göre hazırlayın. Veri hazırlama ve canlı kampanyalar internet gerektirir. Ham eğriler ve ara sonuçlar yerel önbellekte tutulur.

4.3–4.7 ölçümlerinin hepsi tek komutla yeniden üretilir (ayrıntılar 4.7 bölümünde):

```sh
node reproduce.js --stage all
```

Adımlar tek tek de çalıştırılabilir:

```sh
node prepare-long-hosts.js
python long-injections.py --repeats 100 --workers 6
node run-campaign4.js data/long-benchmark/campaign-config.json data/long-benchmark/campaign-auto.json
```

4.3 ve 4.4 deneyleri:

```sh
node null-test-short.js
TESS_BENCH_PER_CLASS=250 node prepare-tess-benchmark.js
node evaluate-tess.js
node prepare-real-long.js
python real-long.py
python pimen-pixels.py
node prepare-real-long-all.js
python real-long.py --targets data/real-long/targets-all.json --out data/real-long/results-all.json
python real-long.py --systematics
node prepare-tic-params.js
python fp-features.py
node prepare-duo-search.js
python duo-search.py
python duo-search.py --pipeline 4.7
python duo-search.py --pipeline current
python completeness.py --pipeline 4.7
python completeness.py
python prepare-gaia-ruwe.py
node external-checks.js
```

`pimen-pixels.py`, sektör 4 hedef piksel dosyasının `.cache/pixels` altında olmasını bekler. Dosya sunucudaki piksel analizi veya `pixelProduct('261136679', '4')` ile indirilir.

Kesilen enjeksiyonlar aynı deney tasarımıyla yeniden başlatıldığında önbellekten devam eder. Farklı bir deney için önce mevcut önbelleği ve sonuçları yedekleyin. Windows'ta etkinleştirme yapmadıysanız `python` yerine `.venv\\Scripts\\python.exe` kullanın.

Önceki deneyler için

```sh
node prepare-tess-benchmark.js
node evaluate-tess.js
node evaluate-injection.js
node evaluate-activity.js
node run-pilot3.js
```

Kepler başlangıç testi `node run-benchmark.js` ile çalışır. Canlı entegrasyon örnekleri `tests/ffi-live.js`, `tests/autonomy-live.js`, `tests/science-live.js`, `tests/discovery-live.js` ve `tests/triceratops-live.js` dosyalarındadır.

## Araçların varsayımları

- Keşif merkezindeki fiziksel uyum dairesel yörünge ve sabit kenar kararması kullanır. Seyreltilmiş çift yıldız ve gezegen modelleri yaklaşık BIC ile karşılaştırılır.
- Gaia G bandı ışık karışımı, TESS açıklığının gerçek piksel yanıtını tam olarak içermez. Piksel farkı ve merkez kayması kalite filtresinden geçen ölçümlere dayanır.
- TRICERATOPS, senaryo öncüllerine ve Monte Carlo örneklemesine bağlı FPP ve NFPP tahminleri sağlar. Başlangıçtaki 10.000 örneklik çalışma keşif amaçlıdır.
- Geçiş bazlı bootstrap en az dört ölçülebilir geçiş gerektirir. Yarıçap aralığı yıldız yarıçapı belirsizliğini içermez.
- Önceki lojistik model 3.000 KOI kaydıyla eğitildi. Yıldız bazlı test AUC değeri 0,772 oldu. İki görünümlü sinir ağının yaklaşık 0,942 AUC değeri sentetik testten gelir. Bu skorlar yeni bir TESS adayının kalibre edilmiş gezegen olasılığı değildir.
- Gözlem planı BJD TDB zamanını ışık yolu düzeltmesiyle UTC'ye çevirir. Efemeris belirsizliği σ² = σ_T0² + n²σ_P² ile yayılır. Pencere ±3σ genişletilir. Yerel hava, ufuk ve teleskop koşulları ayrıca değerlendirilmelidir.
- **TLS** (Hippke ve Heller, 2019) kenar kararmalı şablon kullanır. Raporlanan FAP, beyaz gürültü simülasyonlarına dayanır ve kırmızı gürültülü yıldızlarda iyimserdir.
- **MCMC uydurma** batman ve emcee kullanır. Varsayımlar: dairesel yörünge, Kipping (2013) q1 ve q2 için düzgün öncül, düzgün b, log-düzgün ρ★, beyaz gürültü ve jitter. Uzun kadansta model pozlama süresi boyunca integre edilir. Zincir otokorelasyon süresinin 50 katından kısaysa uyarı verilir.
- **TTV**, katlanmış geçişe uydurulan ve pozlamayla integre edilen yamuk şablonla her geçişin merkezini ölçer. Hatalar χ²/sd ile büyütülür. İlk sürüm sabit şablon kullanıyordu ve bir Kepler hedefinde sahte bir TTV (p = 3e-25) üretti. Şablon uydurulunca sonuç p = 0,86 oldu. Anlamlı bir p değeri tek başına TTV kanıtı değildir.
- **ModShift**, Coughlin ve diğerleri (2016) ölçütlerinin bir yeniden uygulamasıdır: MS1–MS6, σ_FA1 Kepler DR25 TCE sayısıyla. Kepler hattıyla birebir aynı sonuç beklenmemelidir. Ghost/halo testi piksel arka plan verisi gerektirdiği için uygulanmadı.
- **ExoFOP** özeti, `target.php?json` yanıtındaki topluluk takip kayıtlarını sayar: görüntüleme, spektroskopi, zaman serisi ve yakın yıldız eşleri. TFOPWG sınıflandırmasını da gösterir. Yanıt biçimi 2026-12-21'de gerçek veriyle doğrulandı, ancak resmi olarak sürümlenmiyor. Kayıt olmaması gözlem yapılmadığını kanıtlamaz.
- Kepler KOI ile eğitilen lojistik skor TESS hedeflerinde gösterilmez, çünkü TESS'te doğrulanmadı.

## Kaynaklar ve sınırlar

- [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) ve [TOI sütunları](https://exoplanetarchive.ipac.caltech.edu/docs/API_TOI_columns.html)
- [MAST TESS](https://archive.stsci.edu/missions-and-data/active-missions/tess) ve [TESSCut](https://mast.stsci.edu/tesscut/docs/)
- [Gaia arşivi](https://gea.esac.esa.int/archive/); RUWE için [Lindegren ve diğerleri, 2021](https://doi.org/10.1051/0004-6361/202039709)
- [TESS tutulan çift kataloğu](https://archive.stsci.edu/hlsp/tess-ebs), [Prša ve diğerleri, 2022](https://doi.org/10.3847/1538-4365/ac324a)
- [Astropy Box Least Squares](https://docs.astropy.org/en/stable/timeseries/bls.html)
- [TRICERATOPS](https://github.com/stevengiacalone/triceratops) ve [Giacalone ve diğerleri, 2021](https://doi.org/10.3847/1538-3881/abc6af)

Tarama skorları kalibre edilmiş yanlış alarm veya gezegen olasılıkları değildir. Piksel merkezi ve Gaia karışım ölçümleri yaklaşık değerlerdir. Katalog eşleşmesi olmayan bir sinyal de bağımsız takip gözlemi gerektirir. TRICERATOPS sonuçları kullanılan öncüllere ve Monte Carlo örneklemesine bağlıdır.
