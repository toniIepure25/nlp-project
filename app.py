import streamlit as st
import pandas as pd
import requests
from bs4 import BeautifulSoup
from transformers import AutoTokenizer, AutoModelForTokenClassification, pipeline
from datetime import datetime, timedelta
import dateparser # pip install dateparser
import re

# --- 1. CONFIGURATION & STYLING ---
st.set_page_config(page_title="RO-MediaIntel Pro", layout="wide", page_icon="📡")

# Custom CSS for Modern UI
st.markdown("""
<style>
    .reportview-container {
        background: #f0f2f6;
    }
    .stButton>button {
        width: 100%;
        border-radius: 8px;
        height: 3em;
        background-color: #FF4B4B;
        color: white;
    }
    .article-card {
        background-color: #ffffff;
        padding: 20px;
        border-radius: 10px;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        margin-bottom: 15px;
        border-left: 5px solid #FF4B4B;
    }
    .badge {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 4px;
        font-size: 12px;
        font-weight: bold;
        margin-right: 5px;
        color: white;
    }
    .badge-person { background-color: #3498db; }
    .badge-org { background-color: #f1c40f; color: black; }
    .badge-loc { background-color: #2ecc71; }
    .badge-money { background-color: #e74c3c; }
    a { text-decoration: none; color: #2c3e50; font-weight: bold; font-size: 18px; }
    a:hover { color: #FF4B4B; }
    .meta-text { color: #7f8c8d; font-size: 0.9em; }
</style>
""", unsafe_allow_html=True)

# --- 2. AI ENGINE (Cached) ---
@st.cache_resource
def load_model():
    model_name = "dumitrescustefan/bert-base-romanian-ner"
    tokenizer = AutoTokenizer.from_pretrained(model_name)
    model = AutoModelForTokenClassification.from_pretrained(model_name)
    
    # Map IDs to Labels
    model.config.id2label = {
        0: "O", 1: "B-PERSON", 2: "I-PERSON", 3: "B-ORG", 4: "I-ORG",
        5: "B-GPE", 6: "I-GPE", 7: "B-LOC", 8: "I-LOC",
        9: "B-NAT_REL_POL", 10: "I-NAT_REL_POL", 11: "B-EVENT", 12: "I-EVENT",
        13: "B-LANGUAGE", 14: "I-LANGUAGE", 15: "B-WORK_OF_ART", 16: "I-WORK_OF_ART",
        17: "B-DATETIME", 18: "I-DATETIME", 19: "B-PERIOD", 20: "I-PERIOD",
        21: "B-MONEY", 22: "I-MONEY", 23: "B-QUANTITY", 24: "I-QUANTITY",
        25: "B-NUMERIC_VALUE", 26: "I-NUMERIC_VALUE", 27: "B-ORDINAL", 28: "I-ORDINAL",
        29: "B-FACILITY", 30: "I-FACILITY"
    }
    model.config.label2id = {v: k for k, v in model.config.id2label.items()}
    return pipeline("ner", model=model, tokenizer=tokenizer, aggregation_strategy="simple")

nlp = load_model()

# --- 3. INTELLIGENT SCRAPER ENGINE ---
# --- IMPROVED DATE PARSER (Specific Selectors) ---
import unicodedata

def try_parse_date(card_item, url_link):
    """
    Aggressive Date Hunter: Looks for ANY date pattern in the text or URL.
    """
    try:
        # 1. URL STRATEGY (HotNews/G4Media)
        # Matches /2025/12/13/
        url_match = re.search(r'/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/', url_link)
        if url_match:
            return datetime(int(url_match.group(1)), int(url_match.group(2)), int(url_match.group(3)))

        # 2. RAW TEXT HARVEST
        # Get every piece of text from the card
        raw_text = card_item.get_text(" ", strip=True)
        # Normalize: "13.  12. 2025" -> "13.12.2025"
        clean_text = " ".join(raw_text.split())

        # 3. DIGI24 "BLIND" PATTERN
        # We stop looking for "Data publicării". We just look for "13.12.2025"
        # The regex matches: 2 digits + dot + 2 digits + dot + 4 digits
        simple_date_match = re.search(r'(\d{2}\.\d{2}\.\d{4})', clean_text)
        if simple_date_match:
            return datetime.strptime(simple_date_match.group(1), "%d.%m.%Y")

        # 4. HOTNEWS SPECIFIC (Long Format)
        # Matches: "luni, 10 februarie 2025" or "10 februarie 2025"
        # We look for: (Day Name optional) + Number + Month Name + Year
        hn_match = re.search(r'(?:luni|mar[t\u021Bi]|miercuri|joi|vineri|s[a\u0103]mb[a\u0103]t[a\u0103]|duminic[a\u0103])?,?\s*(\d{1,2})\s+(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\s+(\d{4})', clean_text, re.IGNORECASE)
        if hn_match:
            return dateparser.parse(hn_match.group(0), languages=['ro'])
        
        # return parse_short_ro_date(card_item)
            
        # 5. RELATIVE TIME
        # "Acum 2 ore"
        rel_match = re.search(r'acum\s+(\d+)\s+(min|ore|zile)', clean_text, re.IGNORECASE)
        if rel_match:
            val = int(rel_match.group(1))
            unit = rel_match.group(2).lower()
            now = datetime.now()
            if 'min' in unit: return now - timedelta(minutes=val)
            if 'ore' in unit: return now - timedelta(hours=val)
            if 'zile' in unit: return now - timedelta(days=val)

    except Exception:
        pass

    # If all fails, return None so we can see "(Date Failed)"
    return None

# --- IMPROVED SCRAPER WITH PAGINATION ---
def scrape_generic(base_url, max_pages=3):
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}
    all_articles = []
    page_bar = st.progress(0)
    
    for page_num in range(1, max_pages + 1):
        # 1. Pagination Logic
        if page_num == 1: current_url = base_url
        elif "digi24.ro" in base_url: current_url = f"{base_url}?p={page_num}"
        elif "hotnews.ro" in base_url: current_url = f"{base_url}/page/{page_num}"
        else: current_url = f"{base_url}/page/{page_num}"
        
        try:
            response = requests.get(current_url, headers=headers, timeout=5)
            soup = BeautifulSoup(response.content, 'html.parser')
            
            # --- CONTAINER STRATEGY ---
            # Instead of looking for links, we look for the "Boxes" that hold content.
            cards = []
            
            # DIGI24 / HOTNEWS (Standard HTML5)
            cards.extend(soup.find_all('article'))
            
            # G4MEDIA / WORDPRESS (Div based)
            cards.extend(soup.find_all('div', class_=re.compile(r'(post-review|post-card|entry-content|articol-card)')))
            
            # Safety limit
            cards = cards[:40] 

            for card in cards:
                # A. Find Headline inside the Box
                link_tag = card.find('a')
                # Sometimes the first link is an image, find the text link
                if link_tag and not link_tag.get_text(strip=True):
                    headers_tags = card.find_all(['h2', 'h3', 'h4'])
                    for h in headers_tags:
                        if h.find('a'):
                            link_tag = h.find('a')
                            break
                            
                if link_tag and link_tag.has_attr('href'):
                    title = link_tag.get_text(strip=True)
                    link = link_tag['href']
                    if link.startswith('/'): link = "https://" + base_url.replace("https://", "").split('/')[0] + link
                    
                    if len(title) > 25:
                        # B. Find Date inside the SAME Box (The Context is now perfect)
                        pub_date = try_parse_date(card, link)
                        
                        # DEBUG LABEL: Mark if date was found or not
                        if pub_date is None:
                            # If failed, check URL as last resort
                            url_date = try_parse_date_from_url(link)
                            if url_date:
                                pub_date = url_date
                                source_label = f"{base_url.split('/')[2]} (URL Date)"
                            else:
                                pub_date = datetime.now()
                                source_label = f"{base_url.split('/')[2]} (Date Failed)"
                        else:
                             source_label = base_url.split('/')[2]

                        # C. Add to list
                        if not any(a['Link'] == link for a in all_articles):
                            all_articles.append({
                                "Source": source_label,
                                "Headline": title,
                                "Link": link,
                                "Date": pub_date
                            })

        except Exception:
            pass
        
        page_bar.progress(page_num / max_pages)
        
    page_bar.empty()
    return all_articles

# Helper function just for URLs
def try_parse_date_from_url(url_link):
    match = re.search(r'/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/', url_link)
    if match:
        return datetime(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    return None

# --- NEW HELPER FOR SHORT DATES ---
def parse_short_ro_date(card_item):
    """
    Handles dates like '23 ian.' by adding the current year.
    """
    try:
        text = card_item.get_text(" ", strip=True)
        # Match "23 ian" or "23 ian."
        short_match = re.search(r'(\d{1,2})\s+(ian|feb|mar|apr|mai|iun|iul|aug|sep|oct|nov|dec)\.?', text, re.IGNORECASE)
        if short_match:
            # We found "23 ian". We must assume the year.
            day = short_match.group(1)
            month_str = short_match.group(2)
            
            # Use dateparser to parse "23 ian 2025" (adding current year)
            current_year = datetime.now().year
            date_str = f"{day} {month_str} {current_year}"
            parsed = dateparser.parse(date_str, languages=['ro'])
            
            # Logic check: If today is Jan 2025, and we see "23 Dec", it was likely Dec 2024.
            if parsed > datetime.now() + timedelta(days=2): # If date is in future
                date_str = f"{day} {month_str} {current_year - 1}"
                parsed = dateparser.parse(date_str, languages=['ro'])
            
            return parsed
    except:
        pass
    return None


def analyze_headline(text):
    results = nlp(text)
    meta = {"PERSON": [], "ORG": [], "GPE": [], "VALUES": [], "CONTEXT": []}
    
    for item in results:
        tag = item['entity_group']
        word = item['word'].replace("##", "")
        if tag == 'PERSON': meta['PERSON'].append(word)
        elif tag == 'ORG': meta['ORG'].append(word)
        elif tag in ['GPE', 'LOC']: meta['GPE'].append(word)
        elif tag in ['MONEY', 'QUANTITY']: meta['VALUES'].append(f"{word} ({tag})")
        elif tag in ['EVENT', 'FACILITY']: meta['CONTEXT'].append(f"{word} ({tag})")
    return meta

# --- 4. SIDEBAR CONTROLS ---
with st.sidebar:
    st.title("🎛️ Control Panel")
    
    st.subheader("1. Data Sources")
    default_sites = [
        "https://hotnews.ro/c/politica", 
        "https://www.digi24.ro/stiri/actualitate/politica",        
        "https://spotmedia.ro/stiri/politica"
    ]
    
    # DYNAMIC URL INPUT
    custom_url = st.text_input("➕ Add Custom News URL", placeholder="e.g. https://techcrunch.com")
    if custom_url:
        default_sites.append(custom_url)
        st.success(f"Added: {custom_url}")
    
    selected_sites = st.multiselect("Active Sources", default_sites, default=default_sites)
    
    st.divider()
    
    st.subheader("2. Date Filter")
    # Date Range Picker
    today = datetime.now()
    last_month = today - timedelta(days=30)
    date_range = st.date_input(
        "Select Date Range",
        (last_month, today),
        format="YYYY-MM-DD"
    )
    
    st.divider()
    
    run_btn = st.button("🚀 LAUNCH SCRAPER")

# --- 5. MAIN DASHBOARD ---
st.title("📡 RO-MediaIntel Pro")
st.markdown("### Thematic News Aggregation & Intelligence System")

if 'data' not in st.session_state:
    st.session_state['data'] = pd.DataFrame()

if run_btn:
    with st.status("🔍 Scanning Intelligence Stream...", expanded=True) as status:
        all_articles = []
        
        for site in selected_sites:
            st.write(f"Connecting to {site}...")
            news = scrape_generic(site, max_pages=10)
            st.write(f"Found {len(news)} articles.")
            all_articles.extend(news)
            
        status.update(label="Analysis Complete!", state="complete", expanded=False)
        
        # Convert to DataFrame
        if all_articles:
            df = pd.DataFrame(all_articles)
            
            # Run NLP Analysis
            processed_data = []
            progress_bar = st.progress(0)
            
            for i, row in df.iterrows():
                meta = analyze_headline(row['Headline'])
                processed_data.append({
                    **row,
                    "Person": meta['PERSON'],
                    "Org": meta['ORG'],
                    "Loc": meta['GPE'],
                    "Values": meta['VALUES'],
                    "Context": meta['CONTEXT']
                })
                progress_bar.progress((i + 1) / len(df))
            
            st.session_state['data'] = pd.DataFrame(processed_data)
            progress_bar.empty()
        else:
            st.error("No articles found. Check your URLs.")

# --- 6. DISPLAY RESULTS (MODERN UI) ---
if not st.session_state['data'].empty:
    df = st.session_state['data']
    
    show_all = st.checkbox("⚠️ Debug: Ignore Date Filter (Show All Articles)", value=True)
    # FILTER LOGIC (DATE)
    if not show_all:
        # Only apply filter if the box is UNCHECKED
        if len(date_range) == 2:
            start_date, end_date = date_range
            df['Date'] = pd.to_datetime(df['Date']).dt.date
            mask = (df['Date'] >= start_date) & (df['Date'] <= end_date)
            df = df.loc[mask]
    
    st.subheader(f"Found {len(df)} Articles")
    
    # Render Cards
    for index, row in df.iterrows():
        # HTML Injection for Custom Card Look
        
        # Badges Generation
        badges_html = ""
        for p in row['Person']: badges_html += f'<span class="badge badge-person">👤 {p}</span>'
        for o in row['Org']: badges_html += f'<span class="badge badge-org">🏢 {o}</span>'
        for l in row['Loc']: badges_html += f'<span class="badge badge-loc">📍 {l}</span>'
        for v in row['Values']: badges_html += f'<span class="badge badge-money">💰 {v}</span>'
        
        display_date = row['Date'].strftime('%Y-%m-%d %H:%M')
    
        card_html = f"""
        <div class="article-card">
            <div style="display:flex; justify-content:space-between;">
                <span class="meta-text">{row['Source']} • {display_date}</span>
            </div>
            <a href="{row['Link']}" target="_blank">{row['Headline']}</a>
            <div style="margin-top: 10px;">
                {badges_html if badges_html else "<span class='meta-text'>No entities detected</span>"}
            </div>
        </div>
        """
        st.markdown(card_html, unsafe_allow_html=True)

else:
    st.info("👋 Click 'Launch Scraper' in the sidebar to begin.")