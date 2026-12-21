# OrbitScope

## OrbitScope 4.0

**OrbitScope 4.0** menüsü çok sektörlü uzun periyot aramasını, tek geçiş aralıklarını, birleşik kontrolleri ve araştırma paketini sunar. Kampanya hedeflerine sektör listesi verilmezse MAST sorgulanır. SPOC eğrisi bulunamayan sektörler ve sorgu hataları sonuçta gösterilir. Bilinen NASA TOI geçişleri maskelenir. Katalog kontrolü eksik hedefler inceleme sırasına alınmaz.

Arama 2–300 gün aralığında olay çiftlerini eşleştirir ve en az iki ölçülebilir olayı arar. Sektörler ayrı normalize edilir, zaman boşlukları korunur. En fazla 80 olay ve 1.000 başlangıç ephemerisi incelenir. Skor bir yanlış alarm olasılığı sağlamaz. Piksel merkezi, Gaia komşuları ve tek/çift geçiş kontrolleri adaylara uyarı ekler. Tek geçiş aralıkları yıldız yoğunluğu, dışmerkezlik, geçiş geometrisi ve yaklaşık gözlem verimine bağlıdır.

### Gerçek deney sonuçları

İki yıldızın yedi SPOC sektörüyle 2.400 enjeksiyon denemesi yapıldı. 973 denemede en az iki geçiş gözlenebilirdi. 159 doğru periyot geri bulundu. Periyot bazında geri bulma sayıları 400 denemede 14 gün için 118, 30 gün için 31, 60 gün için 2, 100 gün için 8, 200 ve 280 gün için 0 oldu. 280 günlük denemelerin hiçbirinde iki geçiş gözlenemedi. Bu küçük, tekrar kullanılan yıldız örneklemi genel TESS bulunabilirliğini ölçmez.

Otomatik kampanyada TIC 88863718 için MAST altı sektör bildirdi. Dört sektörde SPOC eğrisi bulundu. İki sektör eksik olarak kaydedildi. Katalogda bilinen hedef elendi ve yeni doğrulanmış gezegen bulunmadı. İki hedefli karşılaştırma kampanyası da `data/long-benchmark/campaign.json` dosyasındadır.

### Yeniden üretme

```powershell
npm test
python -m unittest discover -s tests -p test_long_search.py -v
node prepare-long-hosts.js
python long-injections.py --repeats 100 --workers 6
node run-campaign4.js data/long-benchmark/campaign-config.json data/long-benchmark/campaign-auto.json
```

Bilimsel Python ortamı için `requirements-science.txt` kurulumuna bakın. Hazırlama ve kampanya işlemleri internet gerektirir. Ham eğriler yerel önbellekte tutulur. Enjeksiyonlar kesilirse aynı tasarımla kaldığı yerden devam eder. Kaynak adresleri ve ayrıntılı sonuçlar `data/long-benchmark` içindedir. ZIP paketi CSV, SVG, kampanya ve SHA-256 özetlerini içerir.

## OrbitScope 3.0

**OrbitScope 3.0** menüsünde TESS doğrulaması, yöntem karşılaştırması, enjeksiyon sonuçları, keşif pilotu, inceleme panosu ve araştırma paketi bulunur. GitHub Actions her push ve pull request için Node testlerini ve Python sözdizimi kontrolünü çalıştırır.

### Ölçülen sonuçlar

NASA TOI tablosundan 250 farklı TIC için birer SPOC sektörü kullanıldı. 50 yıldız geliştirme, 200 yıldız test kümesine ayrıldı. Ayrım TIC kimliğinin SHA-256 özetiyle yapılır. Test kümesinde 100 CP ve 100 FP kaydı vardır.

| Yöntem | Duyarlılık | Yanlış pozitif oranı |
|---|---:|---:|
| Önceki kurallar | %41 | %28 |
| Ek geçiş tutarlılığı kuralları | %41 | %27 |
| Geliştirme kümesinde eğitilen lojistik model | %32 | %30 |

Yeni model otomatik elemede kullanılmaz. Periyot geri bulma 72/200, doğrulanmış hedeflerde 34/100 oldu. Sınıf etiketinin doğru tahmini ve doğru periyodun bulunması ayrı ölçümlerdir. TOI seçkisi 0,7–20 gün periyot ve 200–100.000 ppm derinlikle sınırlıdır. Bu sonuçlar tüm TESS yıldızlarını temsil etmez.

Altı test yıldızına 96 sentetik geçiş eklendi. 14,2 günlük enjeksiyonlarda geri bulma olmadı. Tek sektörün gözlem süresi ve aramanın en az 2,5 periyotluk taban gereksinimi bu sonucu sınırlar. Değişkenlik filtresi ayrı bir keşif deneyi olarak raporlanır ve otomatik elemede kullanılmaz.

Pilot bir TESSCut alanında çalıştırıldı. Katalog kontrolleri tamamlanmadan sinyaller inceleme adayı olarak kaydedilmez. Pilot sonuçları `data/tess-benchmark/pilot.json` dosyasındadır. İnceleme adayı statüsü gezegen doğrulaması anlamına gelmez.

### Sonuçları yeniden üretme

```powershell
npm test
node prepare-tess-benchmark.js
node evaluate-tess.js
node evaluate-injection.js
node evaluate-activity.js
node run-pilot3.js
```

Veri hazırlama ve pilot işlemleri internet gerektirir. Diğer değerlendirmeler önbellek hazır olduğunda çevrimdışı çalışır. Ham ışık eğrileri Git'e eklenmez. Hazırlama komutu sabitlenmiş kaynak URL'lerinden `.cache/tess-benchmark` dizinini yeniden oluşturur. Pilot için bilimsel Python ortamı gerekir. Başka alanlar için `node run-pilot3.js alanlar.json` kullanın. Dosya `[{"ra":122.58,"dec":-5.51,"sector":34}]` biçimindedir.

Sonuçlar ve kaynak adresleri `data/tess-benchmark` altında saklanır. Uygulamadaki ZIP paketi yöntemleri, CSV ölçütlerini, grafiği, kaynak listesini ve SHA-256 özetlerini içerir. Model ve değişkenlik deneylerinin yeniden ayarlanması için yeni, bağımsız bir test kümesi gerekir.

## OrbitScope 2.0

**OrbitScope 2.0** menüsünde yedi çalışma alanı bulunur.

1. Kör doğrulama, etiketleri tarama tamamlandıktan sonra karşılaştırır. Eğitim yıldızları dışarıda tutulur. Hazır test kümesi 6 doğrulanmış gezegen ve 6 yanlış pozitif içerir.
2. TESSCut kesitlerinde açıklık fotometrisi ve 21 × 21 piksellik alanlarda yerel maksimumlarla yıldız araması yapılır. Alan ızgarası oluşturulup otonom listeye eklenebilir.
3. TRICERATOPS, SPOC ışık eğrisi ve gerçek SPOC açıklıklarıyla FPP, NFPP ve senaryo sonuçlarını hesaplar.
4. Tek geçiş taraması tekil düşüş adaylarını ve sektör bazlı olayları gösterir. Tek olaydan yörünge periyodu çıkarılmaz.
5. Çok sektörlü tarama, sektörleri ayrı normalize eder ve ortak zaman ekseninde Astropy BLS uygular.
6. Otonom hat TIC, FFI veya alan listelerini işler, ön elemeden geçen adayları kaydeder ve ilerlemeyi saklar. Günlük zamanlama isteğe bağlıdır.
7. ZIP paketi HTML raporu, ölçüm CSV’si, analiz JSON’u, kaynaklar ve mevcut doğrulama ve hat sonuçlarını içerir.

TRICERATOPS için ayrı Python ortamı gerekir. Windows PowerShell üzerinde

```powershell
py -3.10 -m venv .venv-triceratops
.\.venv-triceratops\Scripts\python.exe -m pip install -r requirements-triceratops.txt
```

Başka bir ortam için `ORBITSCOPE_TRICERATOPS_PYTHON` yolunu ayarlayın. TRICERATOPS ilk çalışmada katalog ve görüntü verilerini indirir. Hesaplama uzun sürebilir. 10.000 örneklik başlangıç çalışması keşif amaçlıdır. Bilimsel kullanımda Monte Carlo kararlılığını ve yıldız parametrelerini ayrıca inceleyin.

Otonom hedef listesinde her satır `TIC:34,7`, `FFI:122.58,-5.51,34` veya `FIELD:122.58,-5.51,34` biçimindedir. Alan taraması en parlak 6 yerel maksimumu inceler. Alan 21 × 21 pikseldir ve kenar pikselleri dışlanır. Geniş alanlar için ızgara oluşturabilirsiniz. Bir iş en fazla 20 alan veya hedef işler. Zamanlama varsayılan olarak kapalıdır ve yalnızca sunucu açıkken çalışır.

Başlangıç kör testinde 12 örnekte 12 periyot geri bulundu. Ön eleme için TP 3, FP 2, TN 4 ve FN 3 elde edildi. Seçki yüksek sinyalli kısa periyotlu örneklerden oluşur. Duyarlılığın %95 Wilson aralığı yaklaşık %19–81’dir. Bu küçük örnek genel keşif başarısını temsil etmez. `data/benchmark/development.json` geliştirme kümesini, `manifest.json` ayrı test kümesini ve `baseline.json` ölçülen sonuçları içerir.

FFI yıldız bulma parlaklık tepelerine dayanır. Kalabalık alanlarda karışma ve yanlış pozitifler mümkündür. Tek geçiş eşikleri ve BLS skorları aday ön elemesidir. TRICERATOPS sonuçları kullanılan senaryo ve öncüllere bağlıdır.

Canlı entegrasyon kontrolleri

```powershell
node tests/ffi-live.js
node tests/autonomy-live.js
node tests/triceratops-live.js
node run-benchmark.js
```

Veri kaynakları ve yöntemler [MAST TESSCut](https://mast.stsci.edu/tesscut/docs/), [TRICERATOPS](https://github.com/stevengiacalone/triceratops) ve [Giacalone ve diğerleri 2021](https://doi.org/10.3847/1538-3881/abc6af).

NASA Kepler ve TESS gözlemleriyle ötegezegen geçiş adaylarını incelemek için yerel bir web uygulaması.

## Çalıştırma

Node.js 20 veya üzeri gerekir. Ek paket kurulumu gerekmez.

Astropy BLS ve TESS piksel analizi için Python 3 ve bilimsel ortam gerekir. Windows PowerShell üzerinde proje dizininde

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-science.txt
```

Başka bir Python kullanmak için `ORBITSCOPE_PYTHON` değişkenine çalıştırılabilir dosyanın yolunu verin. Python kurulumu olmadan diğer ekranlar çalışır.

```sh
node server.js
```

`npm start` da kullanılabilir.

Tarayıcıda [http://127.0.0.1:3000](http://127.0.0.1:3000) adresini açın. Farklı bir port için `PORT` ortam değişkenini ayarlayın.

## Özellikler

- NASA KOI kataloğundan 12 aday ve MAST arşivinden indirilen gerçek Kepler ışık eğrileri
- Katlanmış geçiş profili ve zaman serisi grafikleri
- Periyot aralığıyla kutu biçimli geçiş araması ve toplu katalog taraması
- Yerel CSV yükleme, arama, katalog dışa aktarma ve tarama geçmişi
- NASA kataloğunu çevrimiçi yenileme ve yeni hedeflerin FITS dosyalarını indirme
- TIC ile MAST sektör araması, TESS ışık eğrileri ve TOI kataloğu
- Tek/çift geçiş, ikincil tutulma, geçişler arası ve TESS sektörleri arası tutarlılık kontrolleri
- BLS periodogramı, yıldız parametrelerinden yarıçap ve yörünge uzaklığı tahmini
- Maskelenmiş geçişlerden sonra ek sinyal araması
- NASA KOI etiketleriyle eğitilmiş lojistik regresyonla sıralama
- Etkileşimli yörünge simülasyonu, gökyüzü haritası ve geçiş takvimi
- Yazdırılabilir PDF raporu ve indirilebilir HTML raporu
- Sentetik geçiş enjeksiyonu ve geri bulma testi, harmonik sonuçların ayrılması
- TESS hedef piksel dosyalarından geçiş içi, dışı ve fark görüntüleri ile yaklaşık merkez kayması
- Astropy BoxLeastSquares ile bağımsız periyot karşılaştırması
- TIC listeleri için elle başlatılabilen veya günlük zamanlanan TESS taraması
- Katlanmış eğri ve tek geçiş profilini kullanan eğitilmiş sinir ağı skoru
- Kalıcı aday durumları ve inceleme notları
- Geçiş bazlı bootstrap ile periyot, derinlik ve yarıçap aralıkları

### Keşif merkezi

1. NASA PSCompPars ve TOI kataloglarını konum, periyot ve harmoniklerle karşılaştırır.
2. Gaia DR3 komşularını sorgular ve G bandında yaklaşık ışık karışımını hesaplar.
3. batman ile dairesel, kenar kararmalı geçiş modeli uydurur.
4. Seyreltilmiş çift yıldız ve gezegen modellerini yaklaşık BIC ile karşılaştırır.
5. Periyot ve derinlik ızgarasında enjeksiyon geri bulma oranı ve Wilson aralığı üretir.
6. Konum ve UTC tarihine göre geçiş boyunca hedef ile Güneş yüksekliğini hesaplar. İsteğe bağlı kadir sınırı, hassasiyet ve kadansla yaklaşık teleskop uygunluğunu değerlendirir.
7. Kaydedilen adayları gerekçeli bir inceleme önceliğiyle sıralar.

Keşif merkezi için bilimsel ortamı yukarıdaki komutlarla kurun. NASA ve Gaia sorguları internet gerektirir. Başarılı sorgular 24 saat önbelleğe alınır. Gaia eşleştirmesi 2 yay saniyesi içindeki en yakın kaynağı kullanır. G bandı karışımı TESS açıklığının gerçek piksel yanıtını içermez.

Fiziksel uyum dairesel yörünge, sabit kenar kararması ve 0,03–30 g/cm³ yıldız yoğunluğu aralığı varsayar. Çift yıldız modeli düzgün parlaklıklı dairesel diskler kullanır. BIC farkları yaklaşık model karşılaştırmasıdır ve yanlış pozitif olasılığı sağlamaz. Gözlem planında BJD TDB ışık zamanı düzeltmesi kullanılır. Hava, yerel ufuk ve teleskop sınırları dahil değildir. Yerel CSV için zaman sistemi bilinmediğinden planlama kapalıdır.

TESS ekranında 88863718, 65212867 ve 107782586 TIC hedeflerinin 34. sektör verileri çevrimdışı hazırdır. TIC 261136679 için 27. sektör de önbellektedir. Diğer sektörler için MAST sorgusu ve açık S3 arşivinden indirme yapılır. TOI kataloğu başlangıçta 16 kayıtlık bir seçkidir. NASA’dan 50 kayda kadar yenilenebilir.

CSV dosyasında `time,flux` başlıklarını ve en az 20 pozitif akı ölçümünü kullanın. Zaman birimi gündür. `PDCSAP_FLUX` ve `SAP_FLUX` başlıkları da desteklenir. Yüklenen dosyalar tarayıcıda işlenir. Geçmişte yalnızca sonuç özeti yerel depolamaya kaydedilir.

## Yöntem ve sınırlar

Uygulama yerel medyanla yaklaşık bir taban düzeltmesi yapar. Dönem ve faz ızgarasında kutu biçimli düşüşleri tarar, güçlü eşleşmeleri daha ince bir ızgarada inceler. Tarama skoru yaklaşık bir sinyal ölçüsüdür. Yanlış alarm olasılığı, çift yıldız ayrımı ve astrofiziksel doğrulama hesaplanmaz. Sonuçlar bilimsel doğrulama gerektirir. Katalogdaki model SNR değerleri NASA arşivinden gelir ve yerel tarama skorlarıyla aynı ölçüm değildir.

Tek/çift ve ikincil tutulma kontrolleri bağımsız gürültü varsayımına dayanır. Yıldız etkinliği ve sistematik hatalar için ek gözlemler gerekebilir. Yarıçap hesabı seyrelme ve yıldız parametrelerindeki belirsizlikleri içermez. Yörünge görünümü şematiktir. Takvim BJD zamanlarını yaklaşık UTC olarak gösterir.

Enjeksiyon testi seçili geçişi maskeler ve kalan eğriye sentetik sinyaller ekler. Sonuçlar seçilen örneklem ve tarama aralığına bağlıdır. Piksel farkı, kalite filtresinden geçen ölçümlerin ortalamalarını kullanır. Merkez kayması pozitif fark akısıyla yaklaşık hesaplanır. Piksel dosyaları ilk kullanımda internetten indirilir ve `.cache/pixels` altında saklanır.

İki görünümlü sinir ağı, gerçek Kepler arka planlarına eklenen sentetik geçişler ve girişimlerle eğitildi. Yıldız bazında ayrılmış sentetik test AUC değeri yaklaşık 0,942’dir. Gerçek adaylar için doğrulanmış olasılık sağlamaz. `node train-advanced.js` modeli yeniden üretir. Bootstrap aralıkları en az dört ölçülebilir geçiş gerektirir ve yıldız yarıçapı belirsizliğini içermez.

Otomatik tarama varsayılan olarak kapalıdır. Ayarları kaydedip etkinleştirdiğinizde sunucunun yerel saatine göre çalışır. Sunucu kapalıyken tarama yapılmaz. Adaylar ve ayarlar `data/workspace.json` dosyasında saklanır. Durdurma, o anda incelenen hedef tamamlandığında uygulanır.

Model, NASA KOI tablosunun KIC sırasındaki ilk 3.000 CONFIRMED ve FALSE POSITIVE kaydıyla eğitildi. Yıldız bazlı ayrımda 2.411 eğitim ve 589 test kaydı kullanıldı. Test AUC değeri 0,772’dir. Skor arşiv sınıflarına benzerlik içindir. TESS ve yeni adaylarda kalibre edilmiş gezegen olasılığı sağlamaz. `node train-model.js` modeli yeniden üretir.

## Veri kaynakları

- [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) — `cumulative` tablosu. Başlangıç seçimi 1–6 Dünya yarıçapı, 3–20 gün periyot ve 500–7000 ppm derinlik aralıklarından model SNR sırasıyla alınmıştır.
- [MAST Kepler arşivi](https://archive.stsci.edu/missions/kepler/lightcurves/) — her hedef için üçüncü mevcut uzun kadanslı ışık eğrisi dosyası kullanılır. Kaynak dosya bağlantısı aday ayrıntılarında bulunur.
- [NASA TOI tablosu](https://exoplanetarchive.ipac.caltech.edu/docs/API_TOI_columns.html) ve [TESS açık arşivi](https://registry.opendata.aws/mast-tess/)
- [NASA geçiş analizi eğitimi](https://heasarc.gsfc.nasa.gov/docs/tess/HowToFindAnExoplanet-UserVersion.html)

İndirilen eğrileri yeniden oluşturmak için Python 3 ve curl ile `python fetch_samples.py` çalıştırılabilir. Mevcut dosyalar korunur. Çevrimiçi yenileme ve indirme internet bağlantısı gerektirir.

`node seed-tess.js TIC_KIMLIGI` MAST üzerinden bir TESS örneği önbelleğe alır. PDF çıktısı için araştırma ekranındaki yazdırma düğmesi tarayıcının PDF olarak kaydetme seçeneğini açar.

## Test

```sh
node --test tests/science.test.js tests/research.test.js tests/ui-flow.test.js tests/validation.test.js tests/workspace.test.js tests/discovery.test.js
```

Gerçek TESS verisiyle Astropy ve piksel entegrasyonunu doğrulamak için `node tests/science-live.js` çalıştırın. Python ortamı ve internet bağlantısı gerekir.

NASA, Gaia, fiziksel uyum ve gözlem planını doğrulamak için `node tests/discovery-live.js` çalıştırın.
