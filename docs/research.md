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

```sh
node prepare-long-hosts.js
python long-injections.py --repeats 100 --workers 6
node run-campaign4.js data/long-benchmark/campaign-config.json data/long-benchmark/campaign-auto.json
```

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
- Gözlem planı yaklaşık UTC dönüşümü ve yıldız/Güneş yüksekliği kullanır. Yerel hava, ufuk ve teleskop koşulları ayrıca değerlendirilmelidir.

## Kaynaklar ve sınırlar

- [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) ve [TOI sütunları](https://exoplanetarchive.ipac.caltech.edu/docs/API_TOI_columns.html)
- [MAST TESS](https://archive.stsci.edu/missions-and-data/active-missions/tess) ve [TESSCut](https://mast.stsci.edu/tesscut/docs/)
- [Gaia arşivi](https://gea.esac.esa.int/archive/)
- [Astropy Box Least Squares](https://docs.astropy.org/en/stable/timeseries/bls.html)
- [TRICERATOPS](https://github.com/stevengiacalone/triceratops) ve [Giacalone ve diğerleri, 2021](https://doi.org/10.3847/1538-3881/abc6af)

Tarama skorları kalibre edilmiş yanlış alarm veya gezegen olasılıkları değildir. Piksel merkezi ve Gaia karışım ölçümleri yaklaşık değerlerdir. Katalog eşleşmesi olmayan bir sinyal de bağımsız takip gözlemi gerektirir. TRICERATOPS sonuçları kullanılan öncüllere ve Monte Carlo örneklemesine bağlıdır.
