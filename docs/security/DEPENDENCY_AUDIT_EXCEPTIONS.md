# Dependency Audit Exceptions

Bu dosya, güvenlik audit kapısında kullanılan **geçici ve dar kapsamlı** istisnaları belgeler.

Şu anda aktif istisna yok: `pnpm audit --prod --audit-level high` istisnasız çalışır.

## Geçmiş

- **GHSA-fc5q-39xc-vjpf — picomatch ReDoS** (2026-11-17 – 2026-12-15): transitive (`@parcel/watcher`, `tinyglobby` / `fdir`). Son tarihte audit bu advisory'yi high olarak raporlamadığı için istisna kaldırıldı.
- **GHSA-2756-j7rr-9464 — unzipper** (high, `exceljs > unzipper`): istisna verilmedi; `pnpm-workspace.yaml` override'ı yamalı 0.12.5'e yükseltildi.

## Yeni istisna kuralları

Yeni bir istisna yalnızca yamalı sürüm yoksa, tek bir GHSA için ve bir son tarihle eklenir. Workflow son tarihten sonra bilinçli olarak fail olur.

Yayınlanmamış bir fork/PR commit'i production dependency olarak pinlenmez; upstream'in resmi paketi tercih edilir.
