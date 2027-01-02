# Historia zmian

Wszystkie istotne zmiany w projekcie są dokumentowane w tym pliku.

## [Unreleased]

## [0.2.93-alpha] - 2027-01-02
### Dodano
- **Interaktywne łączniki w cięciu płaszczyzną (`planeCutConnectors.ts`, `planeCutSection2d.ts`, `useViewportPlaneCutConnectors.ts`, `CutSection.tsx`, `useCutActions.ts`, `cavityMaterial.ts`)**: Dodano interaktywne rozmieszczanie łączników bezpośrednio na przekroju cięcia płaszczyzną wraz z ekstrakcją konturu 2D, podglądem 3D na żywo, wizualizacją gniazd oraz testami jednostkowymi (`planeCutConnectors.test.ts`, `planeCutSection2d.test.ts`).
- **Łącznik zatrzaskowy Snap (`snapConnector.ts`, `cutConnectors.ts`, `cutConnectors.test.ts`, `CutConnectorControls.tsx`)**: Dodano nowy typ łącznika **Zatrzask** (**Snap**) obok **Klucza**, **Magnesu** i **Kołka**, z tłumaczeniami EN/PL i testami jednostkowymi.
- **Łączniki w cięciu linią i krzywą (`cutConnectors.ts`, `cutConnectors.test.ts`, `CutConnectorControls.tsx`, `LineCutSection.tsx`, `CurveCutSection.tsx`, `useCutActions.ts`, `groupCsg.worker.ts`, `groupCsgWorker.ts`, `editor.ts`)**: Dodano opcjonalne łączniki **Klucz** (wpust + gniazdo), **Magnes** (kieszenie po obu stronach) oraz **Kołek** (osobny element + gniazda) umieszczane na środku przekroju cięcia, z automatycznym dopasowaniem rozmiaru, podglądem 3D na żywo (wraz z podglądem luzu), regulacją **Rozmiaru**, **Wysokości**/**Głębokości** i **Luzu**, przełącznikiem strony klucza oraz testami jednostkowymi.
- **Wyginane cięcie linią (`lineCutOps.ts`, `lineCutOps.test.ts`, `useViewportLineCut.ts`, `editor.ts`)**: Dodano punkty kontrolne łamanej (`points?: LineCutPoint[]`), umożliwiające wyginanie płaszczyzny cięcia linią między punktami końcowymi wraz z aktualizacją algorytmu i podglądu.
- **Obsługa gestu dwóch palców w narzędziach cięcia (`touchTwoFingerHandoff.ts`, `useViewportLineCut.ts`, `useViewportOrganicCut.ts`, `ViewportCanvas.tsx`)**: Dodano płynne przesuwanie i powiększanie dwoma palcami na ekranach dotykowych, gdy narzędzie cięcia przechwytuje pierwszy palec; tryb dwóch palców pozostaje zablokowany do podniesienia wszystkich palców, aby uniknąć przypadkowych kliknięć i cięć.
- **Szablony GitHub i aktualizacje CI (`.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md`, `.github/workflows/ci.yml`, `README.md`)**: Dodano szablony zgłoszeń błędów i propozycji funkcji, szablon Pull Requesta, aktualizacje CI oraz odświeżoną dokumentację w `README.md`.

### Zmieniono
- **Przerywana ramka zaznaczenia grup i dopracowanie `TransformBar` (`transformBoxRig.ts`, `viewportSceneHelpers.ts`, `TransformBar.tsx`, `styles.css`)**: Zmieniono obrys zaznaczenia grup na linie przerywane dla wyraźniejszego odróżnienia od pojedynczych obiektów oraz poprawiono wygląd i układ `TransformBar`.
- **Modularna refaktoryzacja głównych plików edytora**: Podzielono duże pliki (`App.tsx`, `ViewportCanvas.tsx`, `ObjectsTreePanel.tsx`, `bevelGeometry.ts`, `bevelTopology.ts`) na mniejsze, spójne hooki i komponenty (`useArrayState`, `useAssemblyCsgCache`, `useGroupIsolation`, `useMeshOps`, `useMirrorAndSymmetrize`, `viewportSceneSync`, `viewportAlignRig`, `viewportAppearance`, `ViewportArrayOverlays`, `useViewportCutPlanePreview`, `measureSavedInteractions`, `ObjectsHeaderActions`, `ObjectsMeasurementsSection`, `ObjectsTreeRow`, `useHierarchyDrag`, `bevelClipping`, `bevelDescriptors`).
- **Dopracowanie mobilnego UI i paneli (`ObjectsTreePanel.tsx`, `InspectorPanel.tsx`, `InspectorHeader.tsx`, `AboutModal.tsx`, `ChangelogModal.tsx`, `PrivacyTabContent.tsx`, `AppearancePopover.tsx`, `TransformBar.tsx`, `usePanelLayout.ts`, `useInspectorAppearancePopover.ts`, `styles.css`)**: Poprawiono responsywność paneli, okien dialogowych i popovera wyglądu na telefonach i w pionie oraz uwzględniono szerszy panel obiektów przy wyliczaniu szerokości paska `TransformBar`.
- **Osobne zatwierdzanie parametrów prymitywów (`PrimitiveDimensionsSection.tsx`, `editor.ts`)**: Dodano `primitiveAppliedParams`, dzięki czemu poszczególne suwaki kształtu prymitywów można zatwierdzać lub odrzucać niezależnie.
- **Scentralizowane tokeny kolorów UI (`uiStyles.ts`, `useUiTheme.ts`, `styles.css`, `index.html`, `public/manifest.webmanifest`, `AppearancePopover.tsx`, `BottomBar.tsx`, `BottomBarPopover.tsx`, `ErrorBoundary.tsx`, `ImageImportModal.tsx`, `MeasureOverlay.tsx`, `TopToolbar.tsx`)**: Wprowadzono wspólne tokeny `UI_COLORS` oparte o zmienne CSS i nieznacznie dopracowano domyślną ciemną paletę (`#181E26` tło, `#10161F` powierzchnie, `#E2E8F0` tekst) oraz zaktualizowano `theme-color` i `background_color` w `index.html` i `manifest.webmanifest`.
- **Ujednolicona klasyfikacja stron cięcia i pomocniki podglądu (`cutClassification.ts`, `cutPreviewHelpers.ts`, `organicCutOps.ts`, `lineCutOps.ts`, `geometryOps.ts`)**: Wydzielono wspólną normalizację normalnej cięcia oraz ważony polem powierzchni środek ciężkości siatki, dzięki czemu cięcie linią, cięcie krzywą i łączniki zawsze spójnie rozróżniają zachowaną i odrzucaną stronę także przy wklęsłych lub wygiętych cięciach.
- **Podpowiedzi narzędzi cięcia i tłumaczenia (`CutSection.tsx`, `LineCutSection.tsx`, `CurveCutSection.tsx`, `InspectorSliderRow.tsx`, `translations.ts`)**: Odświeżono ikonę cięcia krzywą, dodano obsługę tooltipów etykiet (`labelTitle`) w `InspectorSliderRow` oraz uzupełniono teksty i podpowiedzi EN/PL dla łączników i kontrolek cięcia.

### Poprawiono
- **Filtrowanie szwów rysunku technicznego oraz poprawki prymitywów i zapisu (`drawingSeamFilter.ts`, `technicalDrawingRenderer.ts`, `primitives.ts`, `hollowOps.ts`, `magneticSnap.ts`, `threemfFormat.ts`, `projectStorage.ts`, `geometryLifecycle.ts`, `public/sw.js`, `vite.config.ts`)**: Dopracowano filtrowanie szwów na rzutach, obliczenia prymitywów, przypadki brzegowe dla hollow/snap/3MF/zapisu oraz cykl życia geometrii wraz z rozbudowanymi testami jednostkowymi (`hollowOps.test.ts`, `magneticSnap.test.ts`, `organicCutOps.test.ts`, `geometryLifecycle.test.ts`, `projectStorage.test.ts`, `threemfFormat.test.ts`).

## [0.2.92-alpha] - 2027-01-02
### Dodano
- **Popovery opcji przyciągania i nawisów na dolnym pasku (`BottomBar.tsx`, `BottomBarPopover.tsx`, `SnapOptionsPopover.tsx`, `OverhangOptionsPopover.tsx`, `useLongPress.ts`, `App.tsx`)**: Dodano szybkie okna opcji dla przycisków **Przyciąganie** i **Nawisy** bezpośrednio na dolnym pasku (PPM na desktopie lub długie przytrzymanie na dotyku), z przełącznikami **Przyciągaj do siatki** (z krokiem), **Przyciągaj do obiektów**, **Pokaż nawisy** oraz kątem początkowym gradientu nawisów.
- **Parametryczne kontrolki kształtu prymitywów (`primitives.ts`, `primitives.test.ts`, `editor.ts`, `PrimitiveDimensionsSection.tsx`, `usePrimitiveInspectorEdits.ts`, `projectStorage.ts`, `instanceSync.ts`, `geometryOps.ts`)**: Dodano edytowalne parametry `primitiveParams` (liczba ścian/segmentów, kroki rury torusa, promień górny stożka/ostrosłupa oraz szerokość otworu łuku) z testami jednostkowymi, synchronizacją instancji, zapisem w `.aho`/autozapisie oraz niezależnym zatwierdzaniem parametrów kształtu i krawędzi.
- **Kontekstowy nagłówek inspektora (`InspectorHeader.tsx`, `inspectorHintTools.ts`)**: W trybach transformacji nagłówek inspektora wyświetla nazwę zaznaczonego obiektu (lub liczbę zaznaczonych obiektów z poprawną odmianą).
- **Suwak fazy/zaokrąglenia i scentralizowane warstwy `Z` (`EdgeBevelSection.tsx`, `InspectorSliderRow.tsx`, `uiStyles.ts`, `styles.css`)**: Dodano suwak obok pola liczbowego dla rozmiaru krawędzi prymitywu, rozbudowano `InspectorSliderRow` oraz wprowadzono centralne stałe `Z` (`viewportOverlay`, `panel`, `welcome`, `banner`, `modal`, `overlay`, `popover`) w panelach, popoverach, banerach i oknach dialogowych.
- **Podgląd ducha na żywo w Inflate (`inflatePreview.ts`, `InflateSection.tsx`, `InspectorPanel.tsx`)**: Dodano podgląd siatki typu ghost na żywo podczas regulacji przesunięcia w narzędziu Inflate przed zatwierdzeniem.
- **Baner uszkodzonego autozapisu i trwały magazyn (`AutosaveCorruptBanner.tsx`, `useAutosave.ts`, `projectStorage.ts`, `projectFileActions.ts`, `ErrorBoundary.tsx`)**: Dodano interfejs odzyskiwania w razie problemu z odczytem autozapisu z IndexedDB, żądanie trwałego magazynu przeglądarki, przycisk czyszczenia autozapisu i przeładowania w `ErrorBoundary` oraz pomocniki binarnego zapisu/odczytu `.aho` (`encodeProjectFileBytes` / `decodeProjectFileBytes`) z testami (`projectStorage.test.ts`).
- **Lokalny runtime OCCT dla STEP i precache SW (`public/vendor/occt/`, `vite.config.ts`, `public/sw.js`, `vercel.json`)**: Dołączono lokalnie `occt-import-js.js` i `occt-import-js.wasm` dla niezawodnego importu STEP również offline, dodano generowanie listy zasobów precache dla Service Workera podczas buildu (`addholeSwPrecachePlugin`) oraz zaktualizowano nagłówki cache.
- **Tryb czytelny historii zmian i testy E2E Playwright (`ChangelogModal.tsx`, `changelogFormat.ts`, `e2e/smoke.spec.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`, `vitest.config.ts`)**: Dodano przełącznik szczegółów technicznych w `ChangelogModal` (domyślnie uproszczony widok dla użytkownika przez `formatChangelogItemForUser`) oraz testy smoke E2E w Playwright podpięte do CI.

### Zmieniono
- **Ulepszone magnetyczne przyciąganie do obiektów (`magneticSnap.ts`, `magneticSnap.test.ts`, `ViewportCanvas.tsx`)**: Zawężono progi przyciągania do obiektów i stołu (`1.0 mm`), dodano histerezę odklejania (`0.35 mm`) i cache prowadnic styku eliminujący drgania podczas przeciągania, uproszczono wyznaczanie granic wyłącznie z rzeczywistej geometrii siatki oraz zsynchronizowano aktualizacje przeciągania z główną pętlą renderowania.
- **Menu główne w portalu i układ `TransformBar` (`TopToolbar.tsx`, `TransformBar.tsx`, `useTransformBarOrder.ts`)**: Przeniesiono rozwijane menu główne do portalu w `document.body`, aby zawsze było nad panelami, ulepszono zmianę kolejności narzędzi drugorzędnych metodą przeciągnij i upuść (`computeReorderedSecondaryOrder` z testami w `useTransformBarOrder.test.ts`), wyrównano obliczenia szerokości i warstw ze stałymi `Z` oraz ujęto podpowiedzi skrótów klawiszowych w nawiasy.
- **Dopracowanie narzędzi cięcia i auto-margines (`CurveCutSection.tsx`, `LineCutSection.tsx`, `CutSection.tsx`, `useViewportLineCut.ts`, `useViewportOrganicCut.ts`, `cutPreviewHelpers.ts`, `cutAutoMargin.ts`, `organicCutOps.ts`, `lineCutOps.ts`)**: Uproszczono sekcje cięcia linią i krzywą z użyciem `InspectorSliderRow`, wydzielono wspólne pomocniki podglądu cięcia oraz automatyczne wyliczanie marginesu cięcia, a także poprawiono etykietę wartości fazy (`BevelValueLabel.tsx`).
- **Okno Info i porządki w repozytorium (`AboutModal.tsx`, `Icon.tsx`, `addhole.gif`, `choinka-addhole.adiv`)**: Odświeżono układ `AboutModal` i ikony oraz usunięto zbędne pliki demonstracyjne (`addhole.gif`, `choinka-addhole.adiv`).
- **Tłumaczenia (`translations.ts`, `LanguageContext.tsx`, `App.tsx`)**: Dodano klucze EN/PL dla popoverów przyciągania i nawisów na dolnym pasku, parametrycznych kontrolek kształtu prymitywów, liczby zaznaczonych obiektów w nagłówku inspektora, odzyskiwania autozapisu oraz `ErrorBoundary` (717 kluczy w każdym języku, pełna zgodność).

### Poprawiono
- **Czyszczenie prefiksu języka z URL (`LanguageContext.tsx`)**: Po zastosowaniu wybranego języka usuwane są `/pl` i `?lang=` z paska adresu przez `history.replaceState`, przy zachowaniu zapisanego wyboru użytkownika.
- **Polski tooltip (`App.tsx`)**: Poprawiono drobną treść polskiego tooltipa.
- **Cache nawigacji w Service Workerze (`public/sw.js`)**: Zabezpieczono zapisywanie odpowiedzi nawigacji w cache tylko dla poprawnych odpowiedzi (`response.ok`).

## [0.2.91-alpha] - 2026-12-30
### Zmieniono
- **Komunikat o zbyt gęstej siatce w Bevel (`BevelSection.tsx`, `useBevelActions.ts`, `translations.ts`)**: Scalono powielone klucze błędów gęstości siatki w Bevel do jednego krótkiego komunikatu `inspector.bevel.tooDense`, który od razu pokazuje oba limity bezpośrednio ze stałych `BEVEL_MAX_TRIANGLES` (`60k`) i `BEVEL_MAX_SHARP_SEGMENTS` (`8k`).

### Poprawiono
- **Przyciąganie tekstu zachowuje obrót (`textSurfaceSnap.ts`, `ViewportCanvas.tsx`)**: Poprawiono przeciąganie uchwytu przyciągania tekstu do powierzchni tak, aby zachowywało obrót tekstu w jego płaszczyźnie (np. o 90 stopni) na ściankach modelu oraz na stole roboczym zamiast resetować go do pozycji wyjściowej, a także dostosowano próbkowanie krzywizny do obróconej osi tekstu.
- **Przesuwanie tekstu, szczelne wyginanie i artefakty przyciągania (`deformOps.ts`, `textShape.ts`, `textSurfaceSnap.ts`, `ViewportCanvas.tsx`, `magneticSnap.ts`, `translations.ts`, `WatertightWarningBanner.tsx`)**: Zastąpiono podział trójkątów powodujący pęknięcia (open edges) szczelnym cięciem płaszczyznami wzdłuż osi X, zaostrzono symetryczne próbkowanie krzywizny przy krawędziach, nadano priorytet uchwytom gizmo przed kostką przyciągania tekstu z płynnym offsetem i histerezą, usunięto wewnętrzne linie trójkątów styku oraz skakanie po wierzchołkach podczas przesuwania tekstu nad płaszczyznami i przetłumaczono angielskie dopiski w komunikatach o nieszczelności bryły.
- **Eksport 3MF: spawanie wierzchołków i kolory na poziomie obiektu (`fileLoaders.ts`)**: Dodano spawanie wspólnych wierzchołków podczas eksportu 3MF (usuwa błędy otwartych krawędzi wymagające naprawy w Bambu Studio i OrcaSlicer), przypisano dominujący kolor bezpośrednio do całego obiektu przez `<object pid="1" pindex="...">` zamiast malowania każdego trójkąta osobno oraz zapisano jawne `p1`/`p2`/`p3` wyłącznie dla trójkątów o innym kolorze w siatkach wielokolorowych.
- **Lekki i spójny import oraz eksport 3MF / OBJ / GLB z kolorami (`threemfFormat.ts`, `objFormat.ts`, `glbFormat.ts`, `importPartsHelper.ts`, `geometryOps.ts`, `projectFileActions.ts`, `App.tsx`)**: Zastąpiono `ThreeMFLoader` lekkim parserem 3MF obsługującym Production Extension (`p:path`), metadane Bambu Studio / OrcaSlicer (`filament_colour`, `extruder`, `negative_part` jako otwory, pomijanie blokerów i modyfikatorów) oraz kolory per trójkąt (`p1`/`p2`/`p3`); dodano eksport grup jako `<components>` w 3MF z nadpisywaniem koloru grupy; dodano spawany eksport i import OBJ z kolorami sRGB (`v x y z r g b`, quady/n-gony); naprawiono podwójne barwienie GLB przy kolorach wierzchołków i dodano wieloczęściowy import GLB/GLTF z zachowaniem pozycji oraz edytowalnego koloru jednokolorowych części.

## [0.2.9-alpha] - 2026-12-30
### Dodano
- **Tryby narzędzia Miarka: Krawędź i Okrąg Ø (`measureGeometry.ts`, `useViewportMeasure.ts`, `MeasureOverlay.tsx`, `measureTool.ts`, `TransformBar.tsx`, `ObjectsTreePanel.tsx`)**: Dodano podtryby **Punkty**, **Krawędź** i **Okrąg Ø** do mierzenia długości prostych krawędzi oraz średnic okręgów / promieni łuków z podświetleniem geometrii, prefiksami na liście obiektów i testami jednostkowymi (`measureGeometry.test.ts`).
- **Automatyczne rozmieszczanie modeli na stole (`plateArrange.ts`, `sceneHelpers.ts`, `App.tsx`, `ViewportCanvas.tsx`)**: Dodano przycisk automatycznego układania obok ikony ustawień stołu roboczego do równego rozmieszczania modeli na polu roboczym (z testami w `plateArrange.test.ts`).
- **Anonimowe statystyki Umami bez cookies i zakładka Prywatność (`analytics.ts`, `analytics.test.ts`, `PrivacyTabContent.tsx`, `AboutModal.tsx`, `fontLicenses.ts`, `vercel.json`)**: Dodano lekką analitykę bez plików cookie przez Umami Cloud (proxy `/u/*` w `vercel.json`, zliczanie przedziałów czasu sesji, formatów eksportu i importu, użytych narzędzi, presetów stołu, zapisów `.aho`, instalacji PWA i typów błędów bez zbierania IP, nazw plików i treści modeli), nową zakładkę **Prywatność** (EN/PL) z natychmiastowym przełącznikiem opt-out i danymi administratora (`Adivi Adrian Fałkowski`) oraz uzupełniono licencje (`Roboto` Apache 2.0, `occt-import-js` MIT, `Open CASCADE Technology / OCCT` LGPL-2.1).
- **Anulowanie generowania dokumentacji technicznej PDF (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`)**: Dodano obsługę anulowania (`AbortController` i przycisk **Anuluj**) wraz z podglądem bieżącego etapu podczas tworzenia i podglądu rysunku technicznego PDF.

### Zmieniono
- **Lokalny font Inter i zaostrzone CSP (`index.html`, `src/styles.css`, `vercel.json`, `public/sw.js`)**: Usunięto zewnętrzne ładowanie Google Fonts i podpięto lokalne pliki `Inter` z `public/fonts/`, usunięto `fonts.googleapis.com` oraz `fonts.gstatic.com` z CSP i wykluczono `/u/` z cache Service Workera.
- **Opis w oknie Info i dopracowanie tekstów UI (`AboutModal.tsx`, `translations.ts`, `ChangelogModal.tsx`, `WatertightWarningBanner.tsx`, `BottomBar.tsx`, `README.md`, `index.html`)**: Odświeżono opis programu i README z pogrubieniami (`**...**`), skrócono teksty w zakładce Prywatność, poprawiono proporcje ikony ustawień zrzutu na dolnym pasku, usunięto pauzy i półpauzy z tekstów interfejsu i historii zmian oraz zweryfikowano pełną zgodność tłumaczeń EN/PL (637 kluczy w każdym języku).

### Poprawiono
- **Błędy TypeScript funkcji serverless na Vercelu (`api/feedback.ts`)**: Dodano minimalną deklarację `process.env`, jawnie otypowano parametr `(s: string)` w `.map(...)`, eliminując błędy TS na Vercelu bez instalacji `@types/node`, oraz ujednolicono domyślny e-mail na `adrian@adivi.pl`.

## [0.2.8-alpha] - 2026-12-29
### Dodano
- **Eksport rysunku technicznego PDF (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`, `technicalDrawingRenderer.ts`, `technicalDrawingSheet.ts`, `technicalDrawingPdf.ts`)**: Dodano eksport dokumentacji technicznej PDF bezpośrednio w oknie Eksportu z rzutami ISO E (Przód/Bok/Góra), widokiem izometrycznym, wymiarami automatycznymi i ręcznymi, polami nazwy/autora, przełącznikiem orientacji (Poziomo/Pionowo), podglądem oraz pobieraniem (z testami w `technicalDrawingSheet.test.ts` i `technicalDrawingPdf.test.ts`).
- **Subtelna faktura drewna i metalu w dokumentacji (`technicalDrawingRenderer.ts`, `woodShader.ts`, `technicalDrawingExport.ts`)**: Wyeksportowano `WOOD_NOISE_GLSL` z `woodShader.ts` i użyto tych samych funkcji proceduralnych co na modelu 3D (`addholeWoodGrain` oraz `addholeBrushedMetal`) jako bardzo delikatnej, przezroczystej nakładki (`smoothstep`) na rzutach PDF, bez przyciemniania białej powierzchni modelu.
- **Wskaźnik postępu generowania PDF (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`, `translations.ts`)**: Dodano komunikaty etapów (`Przygotowanie modelu`, `Renderowanie rzutów`, `Tworzenie PDF`), cienki pasek postępu (klasa `.addhole-progress-indeterminate`) oraz `yieldToMain()` między ciężkimi krokami, aby interfejs nie zacinał się na złożonych modelach.
- **Wykrywanie obiektów poza stołem i poprawki nawisów (`plateBounds.ts`, `woodShader.ts`, `ObjectsTreePanel.tsx`)**: Dodano pomocnik `plateBounds.ts` (z testami w `plateBounds.test.ts`) oraz usprawniono wizualizację nawisów i drzewo obiektów.

### Zmieniono
- **Kompaktowy układ okna Eksportu (`ExportModal.tsx`, `translations.ts`, `technicalDrawingExport.ts`)**: Przeniesiono `OBJ`, `GLB` i `3MF` (z ikonką `PrintFriendlyBadge`) do jednego wiersza pod `STL` / `STL (.zip)` z opisami na tooltipach, skrócono opis STL do `Jedna siatka` (`Single mesh`) oraz usunięto `A4` / `_a4` z etykiety i nazwy pobieranego pliku PDF.
- **Osie stołu roboczego na poziomie `z = 0` (`sceneHelpers.ts`)**: Przesunięto linie osi X/Y/Z stołu roboczego z `z = 0.12` na `z = 0`.
- **Tłumaczenia (`translations.ts`)**: Dodano klucze EN/PL dla rysunku technicznego, komunikatów postępu oraz zaktualizowanych etykiet eksportu (607 kluczy w każdym języku, pełna zgodność).

### Poprawiono
- **Dopracowanie UI na ekranach mobilnych i w poziomie (`Modals`, `TopToolbar.tsx`, `useViewportBevel.ts`)**: Poprawiono rozmiary, przewijanie i odstępy w oknach dialogowych oraz na pasku narzędzi.
- **Błąd typów w teście (`plateBounds.test.ts`)**: Zmieniono `type` w obiekcie testowym z `"box"` na `"mesh"` i dodano brakujące pole `partCount: 1`, dzięki czemu `npm run typecheck:tests` przechodzi bez błędów.

## [0.2.7-alpha] - 2026-12-28
### Dodano
- **Magnetyczne przyciąganie do obiektów (`magneticSnap.ts`, `ViewportCanvas.tsx`, `PlateSettingsModal.tsx`)**: Dodano niezależne **Przyciąganie do obiektów** (przełączane osobno od **Przyciągania do siatki** w ustawieniach stołu), które przyciąga modele do ścianek, krawędzi, środków, punktów i stołu roboczego (z testami w `magneticSnap.test.ts`).
- **Własna kolejność narzędzi w `TransformBar` (`useTransformBarOrder.ts`)**: Dodano zapisywane przestawianie kolejności narzędzi na pasku transformacji metodą przeciągnij i upuść.
- **Obszary i profile w Deform (`DeformSection.tsx`, `deformOps.ts`, `DeformAxisModeControls.tsx`)**: Dodano niezależny wybór **Obszaru** (**Góra**, **Dół**, **Środek**, **Góra i dół**) dla Taper, Twist i Bend oraz wybór **Profilu** zwężenia (**Liniowy** / **Gładki**) wraz z rozbudowanymi testami w `deformOps.test.ts`.

### Zmieniono
- **Przebudowa Bevel Master (`bevelGeometry.ts`, `bevelTopology.ts`, `useViewportBevel.ts`)**: Duże ulepszenie ekstrakcji topologii krawędzi, dopasowania deskryptorów, obliczeń faz/zaokrągleń i wskazywania krawędzi w viewporcie (z rozbudowanymi testami w `bevelGeometry.test.ts`).
- **Refaktoryzacja i wydzielenie serializacji geometrii**: Rozbito rozbudowane pliki (`App.tsx`, `InspectorPanel.tsx`, `DeformSection.tsx`) na mniejsze komponenty i hooki (`LoadingOverlay`, `InstanceModals`, `InspectorHeader`, `VectorStyleSection`, `DeformAxisModeControls`, `DeformHeightControl`, `DeformParamControl`, `useTaskProgress`, `useUiTheme`, `useTransformAxisCommit`, `useInspectorAppearancePopover`, `useInspectorHollowPreview`, `usePrimitiveInspectorEdits`) oraz wydzielono współdzieloną serializację do `src/three/geometryTransfer.ts`.
- **Tłumaczenia (`translations.ts`)**: Dodano klucze EN/PL dla obszarów i profili Deform, okien łączenia/odłączania instancji (`InstanceModals`), wyrównania obrysu wektora (`Wewnątrz`/`Środek`/`Na zewnątrz`) oraz przycisku **Anuluj** w `LoadingOverlay` (544 klucze w każdym języku, pełna zgodność).

### Poprawiono
- **Wskazywanie krawędzi Bevel w rzucie ortogonalnym i ochrona przed `NaN` (`useViewportBevel.ts`, `bevelGeometry.ts`, `bevelTopology.ts`)**: Poprawiono sprawdzanie widoczności i głębokości krawędzi Bevel dla kamery ortogonalnej, zabezpieczono `extractBevelTopology()` przed nieskończonymi/`NaN` współrzędnymi po skalowaniu oraz dodano bezpieczne wyjście w `collapseInwardFolds()` dla nieprawidłowych wartości miter.
- **Odporność Workera CSG (`groupCsgWorker.ts`, `groupCsg.worker.ts`)**: Dodano sprawdzanie aktualności instancji workera w `onmessage`/`onerror`, obsługę `onmessageerror` z resetem workera, blok `try/catch` wokół `postMessage` (zapobiega blokowaniu kolejki) oraz transfer buforów dla operacji `intersect`.
- **Autozapis, podgląd szyku i cykl życia geometrii**: Ulepszono niezawodność autozapisu (`useAutosave.ts`, `projectStorage.ts`), podglądu szyku (`useViewportArrayPreview.ts`), skrótów klawiaturowych (`useKeyboardShortcuts.ts`) oraz zliczania referencji geometrii (`geometryLifecycle.ts`, `geometryLifecycle.test.ts`).

## [0.2.6-alpha] - 2026-12-26
### Dodano
- **Narzędzie Szyk: Liniowy, Siatka i Kołowy (`ArraySection`, `useViewportArrayPreview`, `arrayOps.ts`)**: Dodano nieniszczący podgląd szyku 3D na żywo w narzędziu **Przesuń i Szyk** (również z menu kontekstowego **Szyk...** oraz paska `TransformBar`) z trybami **Liniowy** (krok/całość), **Siatka** (szczelina/zakres X/Y/Z z przesunięciem co drugiego rzędu o 50%) oraz **Kołowy** (promień, kąt, skok spirali, środek obrotu przy promieniu lub na środku stołu `0,0`, obracanie kopii), interaktywnymi kapsułkami liczby kopii w 3D (`−` / `+` / scroll) i etykietami przeciągania, opcjami **Połącz jako instancje** i **Grupuj wynik** przy zatwierdzaniu, limitem kopii oraz osobną historią Cofnij/Ponów dla zmian szyku (z testami jednostkowymi w `arrayOps.test.ts`).
- **Responsywne menu przepełnienia w `TransformBar`**: Dodano menu **Więcej narzędzi** na węższych ekranach i przy szerokich panelach, aby narzędzia drugorzędne pozostawały łatwo dostępne bez nachodzenia na boczne panele.
- **Blokada poziomego przekroju w cięciu krzywą (`autoLoopCut.ts`, `useViewportOrganicCut.ts`)**: Przytrzymanie `Shift` podczas podglądu/przesuwania pętli Auto-Loop blokuje płaszczyznę cięcia w poziomie (oś świata Z, `forcedNormalLocal`).

### Zmieniono
- **Rzeczywisty postęp upraszczania siatki i pasek nieokreślony (`meshSimplify.ts`, `groupCsg.worker.ts`, `App.tsx`, `styles.css`)**: Zastąpiono symulowany licznik postępu prawdziwym raportowaniem etapów (`Welding vertices`, `Building quadrics`, `Indexing edges`, `Collapsing edges`, `Rebuilding mesh`, `Checking manifold`) dla upraszczania siatki oraz animowanym paskiem nieokreślonym z nazwą etapu i czasem trwania dla pozostałych operacji w tle.
- **Limit punktów w cięciu krzywą (`CurveCutSection.tsx`)**: Zwiększono maksymalną wartość suwaka **Punkty** z `24` do `32`.
- **Stałe 2 miejsca po przecinku w `StepperNumberInput` i spójne odczyty długości**: Dodano prop `decimals` z lokalnym buforem edycji podczas fokusu i `tabular-nums` w `StepperNumberInput` we wszystkich sekcjach inspektora i oknach dialogowych (`Bevel`, `Edge Bevel`, `Cut`, `Hollow`, `Inflate`, `Position`, `Scale`, `Primitive Dimensions`, `Snapping`, `PlateSettingsModal`, `RoundedBoxModal`, `SvgImportModal`), a odczyty w `CurveCutSection`, `LineCutSection` i `HollowSection` przełączono na `fmt()`, eliminując drgania zaokrągleń.
- **Rozszerzony zakres wygięcia Deform (`±360°`) i lepsze cięcie hybrydowych siatek (`deformOps.ts`)**: Zwiększono zakres suwaka Bend z `±180°` do `±360°`, dodano `pruneUnneededPlanes()` i `sliceMeshAtPlanes()`, dzięki czemu płaskie podstawy zachowują czyste cięcia, a gęste organiczne obszary pomijają zbędne cięcie (rozbudowano testy w `deformOps.test.ts`).
- **Porządek narzędzi i czytelniejszy inspektor (`TransformBar`, `InspectorPanel`, `ContextMenu`)**: Zmieniono nazwy **Przesuń** na **Przesuń i Szyk** oraz **Obróć** na **Obróć i Lustro**, dodano ikonę i nazwę `measure` w nagłówku inspektora, ukryto sekcje **Skala** i **Obrót** w trybie **Przesuń i Szyk** oraz dodano kontekstowe przyciski **Zastosuj** / **Reset** podczas aktywnego podglądu szyku.
- **Tłumaczenia (`translations.ts`)**: Dodano 40 kluczy EN/PL dla narzędzia Szyk, menu **Więcej narzędzi** i menu kontekstowego (525 kluczy w każdym języku, pełna zgodność).

### Poprawiono
- **Auto-Loop i bezpieczeństwo cięcia przy zerowej szczelinie (`useViewportOrganicCut.ts`, `organicCutOps.ts`, `lineCutOps.ts`, `cutPlaneOps.ts`)**: Skwantowano cache trafień kursora (`0.5 mm`) i zawężono promień przyciągania do ostrych krawędzi (`8 px → 4 px`) dla płynniejszej pracy pętli na płaskich ścianach low-poly; zabezpieczono `buildOrganicCutterGeometry` dla `kerfMm = 0` (`|| 0.04`); utrzymano lokalne ograniczone ostrza/wstęgi zamiast półprzestrzeni na cały bbox, aby nie nacinać przypadkiem przeciwnej strony pierścieni/łuków (dodając jednocześnie pomocnicze `intersectKeepingVoids` i generatory półprzestrzeni); zwiększono też precyzję pozycji fragmentów po cięciu w `applyCutPiecesToInstances` z `2` do `4` miejsc po przecinku.
- **Niezawodność skrótów Cofnij/Ponów (`useKeyboardShortcuts.ts`, `useUndoRedo.ts`)**: Przeniesiono obsługę `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` do fazy capture z fallbackiem `e.code` (`KeyZ` / `KeyY`) dla innych układów klawiatury oraz dodano znaczniki czasu `lastPastTs` / `lastFutureTs`, aby historia Cofnij/Ponów poprawnie przeplatała się z historią podglądu szyku.
- **Odbudowa tekstur stołu roboczego po utracie WebGL (`sceneHelpers.ts`, `ViewportCanvas.tsx`)**: Dodano `configurePlateCanvasTexture()`, wywołanie `refreshTextures()` przy `webglcontextrestored`, fallback dla braku `CanvasRenderingContext2D.roundRect` oraz `renderOrder = -8` dla etykiety i ikony ustawień stołu.

## [0.2.5-alpha] - 2026-12-24
### Dodano
- **Baner ostrzeżenia o gęstej siatce (`HighPolyBanner`)**: Wyświetla ostrzeżenie dla bardzo gęstych modeli wraz z przyciskiem szybkiego uproszczenia siatki.
- **Baner przepełnionej pamięci autozapisu (`AutosaveQuotaBanner`)**: Wykrywa błąd `QuotaExceededError` w IndexedDB podczas autozapisu i wyświetla komunikat EN/PL z przyciskiem **Zapisz .aho**.
- **Metadane SEO i udostępniania (`index.html`, `robots.txt`, `sitemap.xml`)**: Dodano Open Graph, Twitter Card, `canonical` oraz `hreflang` (`/en`, `/pl`, `x-default`), usunięto `maximum-scale=1.0, user-scalable=no` z viewportu oraz dodano `robots.txt` i `sitemap.xml`.

### Zmieniono
- **Szybszy start i płynniejszy viewport**: Zunifikowano i opóźniono inicjalizację `manifold-3d` WASM (`manifoldRuntime.ts`), wprowadzono leniwe ładowanie `opentype.js`, `STLLoader`/`STLExporter`, `fileLoaders`, `imageTo3d` oraz `AddShapeModal`; zamrożono aktualizację shadow mapy przy samym obracaniu kamerą; użyto prealokowanego `Float32Array` przy imporcie STEP; opakowano główne paski/banery w `React.memo`; scalono `formatNumber.ts` do `format.ts`.
- **Podgląd faktury materiału w ikonie trybu Bryła (`AppearancePopover`, `TextEditorSection`)**: Ikona trybu Bryła pokazuje teraz aktywną fakturę drewna lub metalu.
- **Spójna nazwa eksportu całej płyty (`projectFileActions.ts`)**: Zmieniono domyślną nazwę eksportu całej płyty z `adivi_plate_all.*` na `addhole_plate_all.*`.
- **Jeden format projektu `.aho`**: Projekty są teraz zawsze zapisywane jako `.aho` (wcześniej `.ah3d`); starsze pliki `.adiv` / `.ah3d` / `.adivi` nadal otwierają się normalnie. Zaktualizowano teksty zapisu i błędów EN/PL.
- **Offset płaszczyznowy w Hollow i asynchroniczny Web Worker (`hollowInset.ts`, `hollowOps.ts`, `InspectorPanel.tsx`)**: Zastąpiono przesuwanie wzdłuż uśrednionej normalnej w szybkiej ścieżce Hollow metodą przecięcia unikalnych płaszczyzn (rozkład Jacobiego, najmniejsze kwadraty) wraz z detekcją odwróconych/zwiniętych trójkątów, dzięki czemu ostre narożniki i styki płaskich ścian z łukami zachowują równą grubość lub bezpiecznie przełączają się na SDF. Usunięto próg `>= 10 000` trójkątów w `runHollowPreview`, więc każdy podgląd Hollow działa teraz w Web Workerze z paskiem postępu i przyciskiem Anuluj.
- **Koplanarne upraszczanie rdzenia SDF (`hollowOps.ts`)**: Dodano jednokrotne przejście `Manifold.simplify()` z ultra-małą tolerancją (`<= 0.005 mm`, maks. 2% grubości ścianki) na rdzeniach z fallbacku SDF, które zwija gęstą kratkę na płaskich ścianach bez deformowania cienkich, zakrzywionych powierzchni.
- **Tłumaczenia paska postępu Hollow i krótsza etykieta przekroju (`HollowSection.tsx`, `translations.ts`)**: Dodano klucze EN/PL `inspector.hollow.computing`, `inspector.hollow.computingHint` oraz `inspector.hollow.cancel` (zastępując zakodowane angielskie teksty w `HollowBusyIndicator`) oraz skrócono polską etykietę `inspector.hollow.clipPreview` do `Przekrój`.

### Poprawiono
- **Odzyskiwanie po aktualizacji chunków (`main.tsx`)**: Dodano zabezpieczony jednorazowy handler `vite:preloadError`, który przeładowuje stronę przy błędzie ładowania nieaktualnych leniwych modułów po wdrożeniu nowej wersji.
- **Odbudowa środowiska WebGL i zwalnianie pamięci (`ViewportCanvas.tsx`)**: Tekstura `PMREMGenerator` / `RoomEnvironment` jest odbudowywana po `webglcontextrestored` i poprawnie zwalniana przy odmontowaniu.
- **Szybkość cięcia/przekroju, przyciąganie do osi i układ mobilny**: Poprawiono wydajność podglądu cięcia i przekroju, dokładność przyciągania do osi oraz stylizację na ekranach mobilnych.
- **Szczelność i walidacja manifold w Hollow (`hollowOps.ts`)**: Wymuszono `isManifoldValid()` dla wszystkich rdzeni fast path (także prymitywów i obiektów z fazą) oraz weryfikację szczelności wejściowej i wyjściowej siatki przez `ensureWatertightGeometry()`, zapobiegając zwracaniu uszkodzonych powłok. Dodano testy jednostkowe w `hollowInset.test.ts` i `hollowOps.test.ts`.

### Usunięto
- **Pozostałości osadzania we Framerze**: Usunięto nieużywane właściwości komponentu do osadzania (`colors`, `initialModel`, `scaleRefModel`, `svgDefaults`, `viewerDefaults`, `texts`, `embedded`, `style`) wraz z parametrami URL `?model=`, `?name=`, `?bg=`, `?accent=` i `?accentBorder=` oraz wczytywaniem zdalnych modeli i wzorców skali. Parametr `?lang=` działa bez zmian.

### Bezpieczeństwo
- **Wzmocnienie endpointu zgłoszeń i importu plików (`api/feedback.ts`, `vercel.json`, `fileLoaders.ts`)**: Wyłączono wzmianki na Discordzie (`allowed_mentions`), dodano limit zgłoszeń na klienta (5 / 10 min, `429` + `Retry-After`) z priorytetem zaufanych nagłówków Vercel (`x-real-ip` / `x-vercel-forwarded-for`), walidację `Origin` i opcjonalnego e-maila, 8-sekundowy timeout `fetch`, neutralizację bloków kodu w diagnostyce, zawężono CSP `connect-src`, dodano limity ZIP-bomb dla 3MF (`unzip3mfSafe`: 2 000 plików / 512 MB po rozpakowaniu) oraz `crossOrigin="anonymous"` dla skryptu OCCT.

### Utrzymanie
- Zaktualizowano `fflate` do `0.8.x` i przeniesiono `@types/opentype.js` do `devDependencies`.

## [0.2.4] - 2026-12-22
### Zmieniono
- **Kompaktowy przełącznik Bryła/Otwór w nagłówku inspektora (`InspectorPanel`, `AppearancePopover`)**: Przeniesiono przełącznik Bryła/Otwór do nagłówka prawego panelu w kompaktowym okrągłym układzie (z zachowaniem otwierania palety kolorów nawet po zwinięciu panelu), zastąpiono mały wybór w `AddShapeModal` większym przełącznikiem obok siebie z separatorem (zaktualizowano podpowiedź `modal.add.hint` EN/PL), poprawiono odstęp przerywanego obrysu w `holeIcon` oraz użyto aktywnego koloru akcentu (`accent`) dla przycisku potwierdzenia wypalenia modyfikatorów w `App.tsx`.

### Poprawiono
- **Fałszywe błędy nieszczelności na cienkich trójkątach (`bevelGeometry.ts`, `meshWatertight.ts`)**: Przestano usuwać skończone cienkie trójkąty (slivers) po polu powierzchni *przed* spawaniem wierzchołków w `repairGeometryForManifold()` i `cleanAndWeldGeometry()` (co potrafiło wyrywać dziury w szczelnych siatkach po `Deform`/CSG), oraz dodano opcję `force` w `tryFastWatertightRepair()`, dzięki czemu `buildBaseManifold()` rzeczywiście uruchamia naprawę awaryjną, gdy Manifold odrzuci topologicznie zamkniętą bryłę (dodano test regresyjny w `meshWatertight.test.ts`).
- **Promień łuków/okręgów i rozróżnianie łańcuchów Bevel (`bevelTopology.ts`)**: Użyto rzeczywistego dopasowanego promienia (`meanR` / `fitR`) zamiast przycinania do `minRadius` oraz uwzględniono odległość punktu środkowego w `resolveEdgeDescriptor()`, aby poprawnie rozróżniać otwarte łańcuchy o wspólnych końcach (np. wewnętrzne i zewnętrzne łuki).
- **Cofnij/Ponów na suwakach (`useKeyboardShortcuts.ts`)**: Umożliwiono działanie skrótów `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`, gdy fokus jest na suwaku (`input[type="range"]`).
- **Zachowanie wartości w Deform i fokus na mobile (`DeformSection.tsx`, `BevelValueLabel.tsx`)**: Zachowano wpisywany tekst podczas aktywnej sesji edycji tego samego obiektu w `DeformSection` oraz wyłączono auto-fokus pola wartości `BevelValueLabel` na urządzeniach dotykowych (`pointer: coarse`), aby klawiatura ekranowa nie wyskakiwała niespodziewanie.

## [0.2.3] - 2026-12-21
### Dodano
- **Presety drukarek 3D i prostokątne stoły robocze (`printerPresets.ts`, `PlateSettingsModal`, `sceneHelpers.ts`)**: Dodano pogrupowane presety popularnych drukarek **FDM** i **Żywicznych (SLA)** oraz rozmiary specjalne **Domyślny** (`200×200 mm`), **Duży** (`1×1 m`) i **Bardzo duży** (`10×10 m`), niezależne wymiary stołu **X** / **Y** do `1000 cm` (`10×10 m`), krok siatki do `100 cm` oraz opcjonalną pionową **etykietę drukarki** na krawędzi stołu.
- **Jednostki i przyciąganie w ustawieniach stołu**: Dodano wybór **Jednostek** (`mm`/`cm`) oraz przełącznik i krok **Przyciągania** bezpośrednio w `PlateSettingsModal` (z separatorem nad polami **Oś X/Y/Z** oraz zatwierdzaniem zmian jednostek i przyciągania klawiszem `Enter` w polach **X/Y/Siatka**), zapis `gridDepthCm` i `printerLabel` w plikach projektu `.aho`/`.adiv` i autozapisie IndexedDB, automatyczne skalowanie nowych prymitywów/tekstu (`×10`) na dużych stołach (`> 50 cm`) oraz zwiększony zasięg kamery (`50000`) i maksymalną skalę gizmo (`60`).
- **Przełącznik widoczności wszystkich faz (Bevel)**: Dodano przycisk oka (`Ukryj wszystkie fazy` / `Pokaż wszystkie fazy`) obok **Zastosuj wszystkie** w `BevelSection`.
- **Przyciąganie punktów cięcia krzywą do powierzchni (`curveSurfaceSnap.ts`)**: Dodano rzutowanie przepróbkowanych punktów krzywej na powierzchnię siatki z wykorzystaniem `MeshBVH` (`onResampleCurvePoints` wraz z testem `curveSurfaceSnap.test.ts`), płynniejsze przesuwanie pętli po zakrzywionych powierzchniach z awaryjnym przekrojem równoległym przy krawędziach/fazach oraz podświetlanie przycisku **Pętla** podczas przytrzymania `Alt` w `CurveCutSection`.

### Zmieniono
- **Ujednolicone akcje i nazewnictwo stosu modyfikatorów**: Dodano dolny pasek **Zastosuj wszystkie** / **Reset** w `HollowSection`, ujednolicono etykiety EN/PL (`Accept`/`Bake` → `Apply`/`Apply All`; `Zatwierdź`/`Wypal` → `Zastosuj`/`Zastosuj wszystkie`), zsynchronizowano `scaleUnit` z `lengthUnit` (z zachowaniem `%`), przełączono bazową geometrię Bevel na `getStageInputGeometry` oraz dodano `"Deform"` do `confirmBakeModifiersIfNeeded`.
- **Styl placeholderów**: Dodano delikatniejszy, półprzezroczysty kolor placeholderów dla pól `input`/`textarea` w `styles.css`.

### Poprawiono
- **Wpisywanie dokładnych wartości transformacji**: Wyłączono wymuszone przyciąganie do siatki przy zatwierdzaniu ręcznie wpisanych wartości przesunięcia, skali i długości krawędzi w `ViewportCanvas`.
- **Wygoda wymiarowania narożników (`CornerDimensionCallout`)**: Kliknięcie narożnego uchwytu skali bez przeciągania (`< 5 px`) automatycznie zaznacza pole wymiaru, przejście do kolejnej osi zaznacza jej wartość, a linie wymiarowe utrzymują stały minimalny odstęp ekranowy (`34 px`) od ramki obiektu.
- **Uchwyty gizmo na dużych stołach i autozapis**: Odsunięcie bocznych uchwytów skali skaluje się teraz razem z manipulatorem (`hs`), a autozapis nie nadpisuje już presetów drukarek o szerokości `25 cm` wartością `20 cm`.

## [0.2.2] - 2026-12-21
### Dodano
- **Narzędzie cięcia krzywą (`CurveCutSection`, `useViewportOrganicCut`, `organicCutOps`)**: Dodano tryb cięcia zamkniętą pętlą splajnu w narzędziu Cięcie z trybami zaznaczania **Punkt** i **Pętla**, automatycznym wykrywaniem konturu **Auto-Loop** (`Alt+najazd/klik`, obrót `Alt+Scroll` w `autoLoopCut`), przyciąganiem do ostrych krawędzi (`hardEdgeSnap`), przeciąganymi punktami kontrolnymi 3D, parametrami **Margines**, **Wygięcie krawędzi**, **Spłaszczenie**, **Szczelina**, **Punkty**, wykrywaniem samoprzecięć, kontekstowymi przyciskami **Tnij** / **Usuń odcięte** / **Odwróć** w `TransformBar` (w pełni przetłumaczonymi EN/PL) oraz przywracaniem krzywej po `Undo` (wraz z testami jednostkowymi).
- **Asynchroniczne przeliczanie stosu modyfikatorów (`useAsyncHollowRecalc`)**: Edycja **Deform** na wydrążonym obiekcie przenosi przeliczanie **Hollow** do Web Workera CSG, utrzymując płynne przesuwanie suwaków i wyświetlając podpowiedź o wypaleniu dla złożonych siatek lub komunikat błędu przy niepowodzeniu.

### Zmieniono
- **Ujednolicony stos modyfikatorów (`Bevel → Deform → Hollow`)**: Scalono ewaluację kolejnych etapów w `modifierStack.ts`, zachowano stan **Deform** przy aktualizacji fazy, dodano potwierdzenie i podpowiedzi wypalenia modyfikatorów dla **Inflate** oraz **Remesh**, a także jednowpisowy cache rdzenia i ochronę przed skręceniem (`twist`) oraz szybką ścieżkę dla prostych siatek (`<= 2000` trójkątów) w `hollowOps.ts`.
- **Kolory przycisków w pasku transformacji**: Ujednolicono style przycisków w `TransformBar.tsx` przy użyciu `SPECIAL_TOOL_COLOR` i `MEASURE_COLOR_CSS`.
- **Licznik trójkątów w przycisku siatki**: Dodano liczbę trójkątów zaznaczonego modelu do podpowiedzi (`tooltip`) przełącznika siatki (`Wireframe`) w `BottomBar.tsx`.

### Poprawiono
- **Przycinanie wklęsłych faz (Bevel)**: Dodano płaszczyzny przycinające dla współpłaszczyznowych ścian oraz przycinanie wstążki w `bevelTopology.ts` i `bevelGeometry.ts`, dzięki czemu zbyt duże wklęsłe fazy/zaokrąglenia są równo przycinane przy krawędziach ścian i półek (z nowymi testami w `bevelGeometry.test.ts`).
- **Interakcja w pustej przestrzeni w trybie Bevel**: Kliknięcie poza krawędziami fazy w trybie Bevel przechodzi teraz normalnie do zaznaczania (w tym `Shift`/ramka), przeciągania i obracania kamery; ukryto też gizmo/uchwyty transformacji w trybie cięcia krzywą.
- **Aktualizacja przezroczystości X-Ray**: Dodano `mat.needsUpdate = true` przy przełączaniu materiału obiektu w tryb przezroczystości X-Ray w `sceneHelpers.ts`.
- **Zabezpieczenie cache wnęki Hollow**: Dodano strażnika `if (hollowed === base) return null` w `buildCavityGeometry` (`hollowCavity.ts`).

## [0.2.1] - 2026-12-18
### Zmieniono
- **Ujednolicone pola krokowe `−` / `+`**: Wszystkie duże przyciski `−` / `+` w szerokich polach inspektora i okien dialogowych (`BevelSection`, `EdgeBevelSection`, `HollowSection`, `RemeshAndMeshSection`: `Remesh` i `Clay Polish`, `PrimitiveDimensionsSection`, `TextControls`, `InflateSection`, `DeformSection` oraz `RoundedBoxModal`) korzystają teraz z jednej klasy `.adivi-stepper-input--segmented` / `.adivi-stepper-btn` ze spójnymi stanami hover, active i disabled oraz prostymi wewnętrznymi narożnikami pola liczbowego (`border-radius: 0`).
- **Wyrównanie ikony dyszy**: Nieznacznie przesunięto ikonę dyszy w górę w `PrintFriendlyBadge` dla lepszego wyrównania w pionie.

### Poprawiono
- **Szew na fazowanych cylindrach i łukach**: Zastąpiono `Shape.absarc()` jawnym próbkowaniem wielokąta/łuku i dodano `stripDegenerateTriangles` w `primitives.ts`, usuwając zduplikowane wierzchołki na szwie, zdegenerowane trójkąty, krawędzie niemanifold oraz widoczny szew fazy (dodano testy jednostkowe w `primitives.test.ts`).

## [0.2.0] - 2026-12-18
### Dodano
- **Nieniszczące fazowanie i zaokrąglanie krawędzi (`Chamfer` / `Fillet`)**: Dodano wielozestawowy modyfikator krawędzi (`BevelSection`, `useViewportBevel`, `bevelTopology`, `bevelGeometry`) z profilami `Faza` (`Chamfer`) i `Zaokrąglenie` (`Fillet`), zakresami zaznaczania (`Krawędź` / `Łańcuch` / `Pętla`), interaktywnym uchwytem 3D i podglądem wstążki na żywo, obliczeniami w Web Workerze oraz zapisem w Undo/Redo i plikach projektu `.aho`/`.adiv`.
- **Odznaka druku 3D przy fazowaniu (`Chamfer`)**: Dodano ikonkę dyszy `Łatwe do druku 3D` przy przełącznikach `Faza` / `Chamfer` w `BevelSection`, `EdgeBevelSection` oraz `RoundedBoxModal`.
- **Synchronizacja instancji i praca w grupach**: Dodano obsługę `instanceSync` oraz ulepszono cięcie (`Cut`) i transformacje wewnątrz grup.

### Zmieniono
- **Kolor zaznaczenia zestawu Bevel i polski tooltip**: Podświetlenie krawędzi od razu przyjmuje kolor aktywnego zestawu (nawet gdy jest jeszcze pusty), a polski tooltip `printFriendly` zmieniono na `Łatwe do druku 3D`.

### Poprawiono
- **Migotanie podglądu zestawów Bevel**: Ograniczono widoczność wstążki i obrysu na żywo wyłącznie do aktywnie edytowanego zestawu oraz dodano cache geometrii slotów w `useViewportBevel`, dzięki czemu zmiana w jednym secie nie powoduje migotania pozostałych.

## [0.1.97] - 2026-12-17
### Dodano
- **Rozszerzona biblioteka fontów 3D i import własnych czcionek**: Dodano nowe kroje zaprojektowane do druku 3D oraz polskie fonty (m.in. `Bead`, `Cyrulik`, `Zakład`, `Bona Nova`, `Brygada 1918`, `Signika`, `Anton`, `Pacifico`, `Baloo 2`, `Bungee`, `Bebas Neue`, `Orbitron`, `Overpass`, `Roboto` oraz dodatkowe odmiany Regular/Bold/Black), import własnych plików `.ttf`/`.otf`/`.woff` i odznaki na liście fontów (`Zaprojektowana do druku 3D`, `Do druku 3D`, `Polski krój`, `Szablon`).

### Zmieniono
- **Podgląd fontów na liście wyboru**: Powiększono podgląd nazw fontów (`17 px`, wysokość wiersza `38 px`, maksymalna wysokość listy `380 px`) w `TextFontPicker`, poprawiając czytelność krojów ozdobnych takich jak `Zakład`.
- **Uproszczone sterowanie fontem Bead**: Zastąpiono 12 przycisków (presety + siatka 3×3) dwoma rzędami po 3 przyciski (**Stałe wysokości pod linię 0,42 mm**: `S · 5.6 mm` / `M · 7.2 mm` / `L · 10.0 mm` oraz **Styl**: `Wypukły` / `Wklęsły` / `Otwarty`) wraz z podpowiedziami (`tooltip`).
- **Odznaki fontów i tłumaczenia**: Dodano odznakę drukowania 3D do fontu `Pacifico`, zmieniono angielski tooltip na `Easy for 3D printing` oraz dodano tłumaczenia tooltipów dla odznak polskiego kroju i szablonu (`Stencil`).

## [0.1.96] - 2026-12-17
### Dodano
- **Interaktywne okno historii zmian (`ChangelogModal`)**: Kliknięcie numeru wersji (`v0.1.96`) na ekranie powitalnym otwiera historię zmian z najnowszą wersją rozwiniętą na górze, starszymi wersjami zgrupowanymi po dacie i zwiniętymi domyślnie oraz pełnym polskim tłumaczeniem (`CHANGELOG.pl.md`).
- **Flaga zmiany języka na ekranie powitalnym**: Dodano małą klikalną flagę docelowego języka (`16×11` SVG) obok numeru wersji do szybkiego przełączania między językiem polskim i angielskim.

### Zmieniono
- **Nazwa i powitanie na ekranie powitalnym**: Przywrócono nazwę **Addhole** w polskiej wersji językowej (zamiast `DziurCAD`), zastąpiono napis `Polish DziurCAD` klikalną wersją programu oraz zmieniono polską animację `TypewriterGreeting` na `Cho` → skasuj → `*holernie praktyczny!`.

## [0.1.95] - 2026-12-15
### Dodano
- **Narzędzie Cięcie (`Usuń odcięte` i skróty na pasku)**: Dodano akcję **Usuń odcięte** w `CutSection.tsx` (oraz kontekstowe przyciski **Tnĳ** / **Usuń odcięte** na pasku `TransformBar.tsx` przy aktywnym trybie cięcia). Najechanie na **Usuń odcięte** podświetla usuwaną górną część (`Part A`) w półprzezroczystym stylu **Otworu**, a kliknięcie usuwa `Part A`, utrzymując aktywne narzędzie cięcia i płaszczyznę cięcia na miejscu.

### Poprawiono
- **Formatowanie pozycji płaszczyzny cięcia**: Pola `Z (mm/cm)` oraz `Z (%)` w `CutSection.tsx` zawsze formatują wartość do dwóch miejsc po przecinku (`XX.XX`), dzięki czemu szerokość nie skacze podczas przewijania.
- **Migotanie podglądu cięcia (Z-fighting)**: Usunięto nadmiarową zaślepkę stencil na `sideBMesh` i ukryto `Part A`, gdy nad `planeA` nie ma geometrii, co wyeliminowało migotanie współpłaszczyznowych ścian po użyciu `Usuń odcięte`.

## [0.1.94] - 2026-12-15
### Zmieniono
- **Pasek transformacji**: Zamieniono kolejnością grupy przycisków **Odbij** (`Flip`) i **Lustro** (`Mirror`) w `TransformBar.tsx`, tak aby **Odbij** było jako pierwsze.

## [0.1.93] - 2026-12-14
### Dodano
- **Animowane powitanie na ekranie startowym**: Dodano animację maszyny do pisania `TypewriterGreeting` pod logo na pustej scenie.
- **Podświetlenie po najechaniu i linki zewnętrzne**: Dodano delikatne rozjaśnienie tła przy najechaniu na strefę upuszczania plików i przyciski w `AddShapeModal`, link do `https://www.adivi.pl/` na karcie autora w `AboutModal` oraz link `Adivi Studio` w menu `Info`.

### Zmieniono
- **Ekran powitalny i okno Info**: Powiększono i ujednolicono logo oraz typografię ekranu powitalnego, a także dodano polskie tłumaczenie opisu w `AboutModal`.

## [0.1.92] - 2026-12-14
### Poprawiono
- **Przesunięcie przy edycji wymiaru (Miarka)**: Naprawiono niezgodność jednostek (`cm` vs `mm`) i kolejność rotacji Eulera (`ZYX`) w `handleScaleMeasurement` i `onScaleByFactor` podczas edycji pomiaru między dwoma różnymi obiektami lub grupami: wpisanie docelowej odległości poprawnie przesuwa zaznaczony obiekt/grupę zamiast błędnego skoku lub skalowania.

## [0.1.91] - 2026-12-14
### Zmieniono
- **Podział kodu i modularyzacja**: Skonfigurowano `manualChunks` w Vite (`vendor-react`, `vendor-three`, `vendor-three-bvh`, `vendor-manifold`, `vendor-formats`), zmniejszając główny pakiet z ~1,7 MB do ~587 kB. Rozdzielono `Modals.tsx` na `src/components/modals/` oraz wydzielono moduły pomocnicze z `TopToolbar.tsx`, `ViewportCanvas.tsx` i `App.tsx`.
- **Ekran ładowania**: Dodano opóźnienie `180 ms` przed pokazaniem pełnoekranowego komunikatu ładowania, aby szybkie operacje (jak Połącz/Grupuj na prostych bryłach) nie powodowały mignięcia ekranu.
- **Miarka i grupy**: Zgrupowane obiekty udostępniają jeden wspólny zestaw punktów przyciągania (`collectMeasureKeyPointTargets`) i zachowują przypięte pomiary podczas przesuwania lub scalania (`handleUnifyGroup`).

### Poprawiono
- **Prowadnice wyrównania**: Obliczono ramki wyrównania na podstawie rzeczywistej geometrii siatki (`computeMeasureMeshBox`) zamiast narożników zaznaczenia, uniesiono poziome prowadnice lekko ponad stół (`0.25 mm`), usunięto zbędne linie pomocnicze i wyłączono przezroczystość prowadnic z poprawnym testem głębi.
- **Testy jednostkowe**: Dodano bezstratne wsparcie atrybutu `uv` w `compactIndexedGeometry` i przeniesiono `tests/hardEdgeUnshrink.test.mjs` do Vitest (wszystkie 5 zestawów / 16 testów przechodzi).

## [0.1.90] - 2026-12-14
### Dodano
- **Narzędzie Deformacji**: Dodano niedestrukcyjną deformację siatki (`DeformSection`, `deformOps.ts` wraz z testami jednostkowymi) w inspektorze.
- **Polska lokalizacja (i18n)**: Dodano `LanguageContext` oraz polskie i angielskie tłumaczenia w pasku narzędzi, inspektorze, oknach modalnych i nakładkach.
- **Wyrównaj i rozmieść V2**: Dodano interaktywną nakładkę wyrównania i rozmieszczania w widoku 3D (`AlignOverlay.tsx`) oraz rozbudowano `AlignSection`.
- **Ulepszenia Miarki**: Dodano obsługę wielu pomiarów naraz, pomiar między dwoma obiektami, przyciąganie do środków oraz znaczniki punktów.
- **Wielokrotny wybór i wiele otworów**: Dodano zaznaczanie wielu obiektów (`Shift + Klik`) oraz obsługę wielu otworów jednocześnie.

### Zmieniono
- **Pasek narzędzi i inspektor**: Zmieniono kolejność sekcji narzędzi, ukryto zbędne kontrolki wyrównania w trybie transformacji i dopracowano `TransformBar` oraz `BottomBar`.
- **Materiały instancji**: Dodano obsługę indywidualnych materiałów dla instancji oraz usprawniono ich synchronizację.

### Poprawiono
- Naprawiono propagację materiałów grupy, stan koloru przycisku blokady proporcji oraz zachowanie kamery podczas ruchu w trybie Miarki.

## [0.1.81] - 2026-12-14
### Zmieniono
- **Import 3MF**: Przyspieszono parsowanie plików 3MF przez eliminację nadmiarowego rozpakowywania archiwum i pełnego parsowania XML DOM, wstępną alokację buforów `Float32Array` oraz zastąpienie wyszukiwań `groups.find()` przypisaniem kolorów grup w czasie $O(V + G)$.
- **Postęp importu i anulowanie**: Dodano pasek postępu oraz przycisk **Anuluj** (`AbortController`) dla długich operacji importu w `handleImportFiles` i `handleImportRefModel`.

### Poprawiono
- Naprawiono błędy kompilacji TypeScript w `src/App.tsx` (odwołania do `group`, dostęp do `x`/`y`/`z` w `Vec3` przy łączeniu instancji oraz usunięto nieużywane właściwości w `InspectorPanel`).

## [0.1.80] - 2026-12-12
### Poprawiono
- Cofnij/Ponów (`Ctrl+Z` / `Ctrl+Y`) natychmiast aktualizuje transformacje obiektów w widoku 3D zamiast utrzymywać nieaktualny stan interakcji do następnej edycji.
- Pola obrotu w inspektorze aktualizują widok 3D na żywo podczas wpisywania lub klikania kroków, tak jak Pozycja i Skala.
- Gizmo obrotu w widoku 3D używa pełnego składania kwaternionów dla kątów Eulera `x`/`y`/`z` i nie przyciąga już pozycji obiektu do siatki podczas obrotu.

## [0.1.79] - 2026-12-11
### Zmieniono
- Narzędzie Wydrążania (`Hollow`) wyświetla wyraźną kartę postępu bezpośrednio pod suwakiem grubości (spinner, animowany pasek postępu, czas trwania), gdy gęsta siatka jest przeliczana w workerze w tle.

## [0.1.78] - 2026-12-11
### Zmieniono
- Przeniesiono podgląd `Hollow` dla gęstych siatek (>= 10 tys. trójkątów) do Web Workera `groupCsg.worker` z automatycznym anulowaniem nieaktualnych zadań, aby interfejs pozostał płynny.
- Ekran `Loading...` pojawia się natychmiast po upuszczeniu/wybraniu pliku 3D, zanim rozpocznie się odczyt bufora i parsowanie, co zapobiega duplikatom upuszczenia.

## [0.1.77] - 2026-12-11
### Zmieniono
- Przyspieszono raycasting 3D (`Miarka`, `Połóż na ścianie`, zaznaczanie) dzięki leniwym drzewom `MeshBVH` (`three-mesh-bvh`) i trybowi `firstHitOnly` dla gęstych siatek.
- Przełączono migawki Cofnij/Ponów oraz stany przywracania operacji na współdzielenie geometrii `BufferGeometry` z licznikiem referencji (Copy-on-Write) zamiast klonowania buforów wierzchołków przy każdym kliknięciu.
- Zastąpiono liniowe skanowanie wierzchołków w `lowestSolidWorldZ` i `applyLayOnFace` zapytaniami `O(1)` po bounding-box oraz `O(log N)` po BVH z buforowaniem `ensureBoundingBox`.
- Dodano bezstratne indeksowanie wierzchołków `Float32` przy wczytywaniu STL/3MF/STEP/projektów (~3x mniejsze zużycie VRAM i ~6x mniej wywołań vertex shadera) wraz z buforowaniem topologii dla `Połóż na ścianie`, `partCount` i `bed_contact`.
- Ograniczono zbędne przerysowania WebGL i raycasty w `ViewportCanvas`, gdy podgląd pod kursorem się nie zmienia.
- Wdrożono przyrostowy autozapis w IndexedDB kluczowany przez `geometry.uuid` z harmonogramowaniem `requestIdleCallback`.

## [0.1.76] - 2026-12-11
### Dodano
- Dodano narzędzie **Retopologia** (`Retopo`) w panelu Pompuj & Siatka z 5 poziomami gęstości (1-5) i obsługą resetu, równomiernie przebudowujące trójkąty powierzchni z zachowaniem ostrych krawędzi.

## [0.1.75] - 2026-12-11
### Zmieniono
- Przybliżono domyślną pozycję początkowej kamery do stołu roboczego po uruchomieniu.

## [0.1.74] - 2026-12-11
### Zmieniono
- Wydzielono `geometryUtils.ts` (`normalizeBottomCenter`, `sealCoincidentVertices`, `baseDimCmFromGeometry`, `cloneGeometryWithScale`) z `geometryOps.ts` z re-eksportami.

## [0.1.73] - 2026-12-11
### Zmieniono
- Wydzielono `GroupMiniatureDots` z `TopToolbar.tsx` do `src/components/toolbar/GroupMiniatureDots.tsx`.

## [0.1.72] - 2026-12-11
### Zmieniono
- Wydzielono `viewportHelpers` i `CalloutOverlays` z `ViewportCanvas.tsx` do `src/components/viewport/`.

## [0.1.71] - 2026-12-11
### Zmieniono
- Wydzielono główne sekcje inspektora (`AlignSection`, `ScaleSection`, `PositionSection`, `RotationSection`, `EdgeBevelSection`, `PrimitiveDimensionsSection`, `InflateSection`, `HollowSection`, `RemeshAndMeshSection`, `SnappingSection`) do `src/components/inspector/`.

## [0.1.70] - 2026-12-11
### Zmieniono
- Wydzielono `TextControls` (`TextMmField`, `TextFontPicker`) i funkcje `meshOpRestore` z `InspectorPanel.tsx` do `src/components/inspector/`.

## [0.1.69] - 2026-12-11
### Zmieniono
- Wydzielono hooki `useUndoRedo` i `useKeyboardShortcuts` z `App.tsx` do `src/hooks/`.

## [0.1.68] - 2026-12-11
### Dodano
- Skonfigurowano Vitest (`npm test`, `npm run test:watch`) i dodano pierwsze testy jednostkowe dla `geometryLifecycle`.

## [0.1.67] - 2026-12-11
### Dodano
- Zainicjowano plik `CHANGELOG.md`.
