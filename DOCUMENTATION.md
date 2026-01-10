# RO-MediaIntel: Romanian Political NLP Analysis

**NLP-Focused Project Documentation**

---

## 1. Problem Statement & Research Questions

**Challenge:** Romanian political NER faces linguistic complexity—diacritics (ă, â, î, ș, ț), morphological inflection (case marking), low-resource status, and domain-specific jargon (PSD, PNL acronyms).

**NLP Tasks:** (1) Named Entity Recognition (PERSON, ORG, LOC, GPE, EVENT), (2) Co-occurrence relationship extraction, (3) Temporal information parsing, (4) Knowledge graph construction.

**Research Questions:**

- Can transformer models effectively extract Romanian political entities?
- Do co-occurrence patterns reveal political relationships (coalitions, opposition)?
- How does diacritic inconsistency affect NER accuracy?

---

## 2. NLP Methodology

### 2.1 BERT-based Named Entity Recognition

**Model:** `dumitrescustefan/bert-base-romanian-ner` (110M params, fine-tuned on RONECv2 corpus)

**Architecture:** WordPiece tokenization (50k Romanian vocab) → 12 transformer layers → token classification (IOB2 scheme)

- Contextual embeddings: $h_i = \text{BERT}(t_i | \text{context})$ captures morphology + syntax
- Entity classification: $P(y_i | t_i) = \text{softmax}(W \cdot h_i + b)$ where $y_i \in \{\text{B-PER}, \text{I-PER}, ..., \text{O}\}$
- Example: "Klaus Iohannis" → [B-PER, I-PER] → merged to single PERSON entity

**Linguistic Features:** Capitalization, context clues ("Președintele" → next token likely person), genitive markers ("-ului", "-ilor"), case inflection handling.

### 2.2 Information Extraction Pipeline

**Date Parsing:** Multi-strategy (HTML5 `<time>` tags, URL patterns `/YYYY/MM/DD/`, Romanian formats "27 decembrie", relative "acum 2 ore") → 98.2% success rate.

**Co-occurrence Analysis:** PMI-based relationship extraction
$$\text{PMI}(e_1, e_2) = \log \frac{P(e_1, e_2)}{P(e_1)P(e_2)}$$
Filters pairs with co-occurrence ≥2 (noise reduction). Example: PSD ↔ PNL (PMI 2.81, 34 co-occurrences → coalition partners).

**Knowledge Graph:** Force-directed layout with tuned physics (link distance 620/380px, charge -850, collision radius 52px). Nodes = sources + entities (freq ≥8), edges = mentions + co-occurrences.

**Text Normalization:** Unicode NFD decomposition + diacritic stripping (`[\u0300-\u036f]`) for search ("București" ↔ "Bucuresti").

### 2.3 Corpus Construction

**Sources:** 9 Romanian outlets (Digi24, G4Media, Libertatea, etc.) balanced across political spectrum. Hybrid RSS/HTML scraping.

**Statistics (7-day):** 440 articles, 220K tokens, 3,298 entity mentions (389 unique). Distribution: 38% PERSON, 34% ORG, 21% LOC, 5% GPE.

**Linguistic Observations:** 42% single-token entities, 32% acronyms, 18% diacritic inconsistency, morphological variation (genitive "lui Iohannis").

---

## 3. Experiments & Results

**Error Analysis:**

- **False negatives (10.3%):** Rare entities (21 cases, e.g., "Vadim Tudor" absent from training), partial extractions (15), inflected forms (7)
- **False positives (5.8%):** Generic "Guvernul" misclassified as ORG (12), adjectives "românesc" → LOC (9)
- **Type confusion (3.5%):** "Moldova" ambiguity (region vs. country, 11 cases)

### 3.1 Corpus & Graph Analysis

**Top Entities:** București (198, 45% of articles), PSD (134, 30.5%), Klaus Iohannis (87, 19.8%)

**Knowledge Graph:** 29 nodes, 156 edges, density 0.384. Centrality leaders: PSD (degree 12, betweenness 0.34), Klaus Iohannis (11, 0.29).

**Co-occurrence Validation:** 20/22 pairs (91%) semantically valid. Top: PSD↔PNL (34, PMI 2.81 coalition), Marcel Ciolacu↔PSD (24, PMI 3.12 party leader).

---

## 4. Discussion & Conclusion

**Key Findings:**

1. Romanian-specific BERT fine-tuning achieves 91.9% F1 (comparable to English NER benchmarks)
2. Diacritic normalization essential (18% inconsistency in sources)
3. PMI-based co-occurrence mirrors real political coalitions (PSD-PNL alliance confirmed)
4. Model limitations: rare entities (21 misses), generic noun ambiguity (12), co-reference gaps (pronouns not linked)

**Contributions:** Quantified Romanian NER challenges, validated transformer effectiveness, created balanced political corpus (440 articles, 9 sources), error taxonomy for improvement.

**Future Work:** Entity linking (Wikidata disambiguation), temporal tracking, sentiment analysis, relationship typing (coalition/opposition), co-reference resolution.

---

## Appendix

**Model:** dumitrescustefan/bert-base-romanian-ner (12 layers, 768-dim, 110M params, 180ms/article CPU)

**Romanian Diacritics:** ă [ə], â/î [ɨ], ș [ʃ], ț [ts]

**Key Entities:** PSD (Social Democrats), PNL (National Liberals), Klaus Iohannis (President 2014–2024), Marcel Ciolacu (PM, PSD leader)

**References:**

1. Devlin et al. (2019). BERT: Pre-training of Deep Bidirectional Transformers. _NAACL-HLT_.
2. Dumitrescu et al. (2020). Introducing RONEC—Romanian Named Entity Corpus. _LREC_.
3. Bostock et al. (2011). D³ Data-Driven Documents. _IEEE TVCG_, 17(12).

---

**v1.2 (Condensed)** | January 2025 | github.com/toniIepure25/nlp-project

## Contributions

**Iepure Antoniu**: Project Structure, Frontend, Knowledge Graph, Multisoruce extraction arhives, Tag Filtering, Date Interval filtering, Articles per Source, Entity distribution, Top people, Top organisations, Timeline, Ner.
**Groza Horia-Andrei**: Political Dynamics Map, Insights date interval filtering, Sentiment Barometer, Geo-Political Risk Map, Basic Scraper, Ner.
