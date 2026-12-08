import re
import unicodedata
from unidecode import unidecode

# Maps all 63 province/city codes (matching frontend/src/data/provinces.js)
# to display name and keywords found in GDT Tax Authority names ("Cơ quan thuế").
PROVINCE_TAX_KEYWORDS: dict[str, tuple[str, tuple[str, ...]]] = {
    "HCM": ("TP. Hồ Chí Minh (Sài Gòn)", ("HO CHI MINH", "TP HCM", "TPHCM", "SAI GON", "THU DUC", "CU CHI", "HOC MON", "BINH CHANH", "NHA BE", "CAN GIO")),
    "HN": ("Hà Nội", ("HA NOI", "HANOI", "HA TAY", "SON TAY", "BA VI", "MY DUC", "UNG HOA", "THUONG TIN", "PHU XUYEN", "SOC SON", "DONG ANH", "GIA LAM", "THANH TRI", "ME LINH")),
    "DN": ("Đà Nẵng", ("DA NANG", "HAI CHAU", "THANH KHE", "SON TRA", "NGU HANH SON", "LIEN CHIEU", "CAM LE", "HOA VANG")),
    "HP": ("Hải Phòng", ("HAI PHONG", "THUY NGUYEN", "AN DUONG", "KIEN AN", "DO SON", "CAT HAI")),
    "CT": ("Cần Thơ", ("CAN THO", "NINH KIEU", "BINH THUY", "CAI RANG", "O MON", "THOT NOT")),
    "AG": ("An Giang", ("AN GIANG", "LONG XUYEN", "CHAU DOC", "TAN CHAU")),
    "BRVT": ("Bà Rịa - Vũng Tàu", ("BA RIA", "VUNG TAU", "PHU MY", "LONG DIEN", "XUYEN MOC")),
    "BG": ("Bắc Giang", ("BAC GIANG", "VIET YEN", "HIEP HOA", "LUC NAM")),
    "BK": ("Bắc Kạn", ("BAC KAN", "BA BE", "CHO DON")),
    "BL": ("Bạc Liêu", ("BAC LIEU", "GIA RAI", "HONG DAN")),
    "BN": ("Bắc Ninh", ("BAC NINH", "TU SON", "YEN PHONG", "QUE VO", "TIEN DU")),
    "BTRE": ("Bến Tre", ("BEN TRE", "BA TRI", "BINH DAI", "MO CAY", "CHO LACH")),
    "BDINH": ("Bình Định", ("BINH DINH", "QUY NHON", "AN NHON", "HOAI NHON", "TAY SON")),
    "BD": ("Bình Dương", ("BINH DUONG", "THU DAU MOT", "DI AN", "THUAN AN", "BEN CAT", "TAN UYEN", "SONG BE")),
    "BP": ("Bình Phước", ("BINH PHUOC", "DONG XOAI", "PHUOC LONG", "BINH LONG")),
    "BTH": ("Bình Thuận", ("BINH THUAN", "PHAN THIET", "LA GI", "TUY PHONG", "BAC BINH")),
    "CM": ("Cà Mau", ("CA MAU", "NAM CAN", "U MINH", "TRAN VAN THOI", "MINH HAI")),
    "CB": ("Cao Bằng", ("CAO BANG", "TRUNG KHANH", "HOA AN")),
    "DL": ("Đắk Lắk", ("DAK LAK", "DAC LAC", "BUON MA THUOT", "BUON HO")),
    "DNO": ("Đắk Nông", ("DAK NONG", "DAC NONG", "GIA NGHIA")),
    "DB": ("Điện Biên", ("DIEN BIEN", "MUONG LAY")),
    "DNAI": ("Đồng Nai", ("DONG NAI", "BIEN HOA", "LONG KHANH", "LONG THANH", "NHON TRACH", "TRANG BOM", "XUAN LOC")),
    "DT": ("Đồng Tháp", ("DONG THAP", "CAO LANH", "SA DEC", "HONG NGU")),
    "GL": ("Gia Lai", ("GIA LAI", "PLEIKU", "AN KHE", "AYUN PA")),
    "HG": ("Hà Giang", ("HA GIANG", "VI XUYEN", "DONG VAN")),
    "HNAM": ("Hà Nam", ("HA NAM", "PHU LY", "DUY TIEN")),
    "HT": ("Hà Tĩnh", ("HA TINH", "HONG LINH", "KY ANH")),
    "HD": ("Hải Dương", ("HAI DUONG", "CHI LINH", "KINH MON")),
    "HGI": ("Hậu Giang", ("HAU GIANG", "VI THANH", "NGA BAY")),
    "HB": ("Hòa Bình", ("HOA BINH", "LUONG SON", "MAI CHAU")),
    "HY": ("Hưng Yên", ("HUNG YEN", "MY HAO", "VAN GIANG", "KHOAI CHAU")),
    "KH": ("Khánh Hòa", ("KHANH HOA", "NHA TRANG", "CAM RANH", "NINH HOA", "VAN NINH")),
    "KG": ("Kiên Giang", ("KIEN GIANG", "RACH GIA", "HA TIEN", "PHU QUOC")),
    "KT": ("Kon Tum", ("KON TUM", "DAK HA", "NGOC HOI")),
    "LCH": ("Lai Châu", ("LAI CHAU", "THAN UYEN", "PHONG THO")),
    "LD": ("Lâm Đồng", ("LAM DONG", "DA LAT", "BAO LOC", "DUC TRONG", "DI LINH")),
    "LS": ("Lạng Sơn", ("LANG SON", "CAO LOC", "HUU LUNG")),
    "LCA": ("Lào Cai", ("LAO CAI", "SA PA", "SAPA", "BAO THANG")),
    "LA": ("Long An", ("LONG AN", "TAN AN", "BEN LUC", "DUC HOA", "CAN GIUOC", "CAN DUOC")),
    "ND": ("Nam Định", ("NAM DINH", "HAI HAU", "XUAN TRUONG", "GIAO THUY", "NAM TRUC")),
    "NA": ("Nghệ An", ("NGHE AN", "VINH", "CUA LO", "DIEN CHAU", "QUYNH LUU")),
    "NB": ("Ninh Bình", ("NINH BINH", "TAM DIEP", "HOA LU", "GIA VIEN")),
    "NT": ("Ninh Thuận", ("NINH THUAN", "PHAN RANG", "THAP CHAM")),
    "PT": ("Phú Thọ", ("PHU THO", "VIET TRI", "PHU NINH", "LAM THAO")),
    "PY": ("Phú Yên", ("PHU YEN", "TUY HOA", "SONG CAU", "DONG HOA")),
    "QB": ("Quảng Bình", ("QUANG BINH", "DONG HOI", "BA DON", "BO TRACH")),
    "QNAM": ("Quảng Nam", ("QUANG NAM", "TAM KY", "HOI AN", "DIEN BAN", "NUI THANH")),
    "QNG": ("Quảng Ngãi", ("QUANG NGAI", "DUC PHO", "BINH SON")),
    "QNI": ("Quảng Ninh", ("QUANG NINH", "HA LONG", "CAM PHA", "UONG BI", "MONG CAI", "QUANG YEN")),
    "QT": ("Quảng Trị", ("QUANG TRI", "DONG HA", "VINH LINH", "HAI LANG")),
    "ST": ("Sóc Trăng", ("SOC TRANG", "VINH CHAU", "NGA NAM")),
    "SL": ("Sơn La", ("SON LA", "MOC CHAU", "MAI SON")),
    "TN": ("Tây Ninh", ("TAY NINH", "HOA THANH", "TRANG BANG", "GO DAU")),
    "TB": ("Thái Bình", ("THAI BINH", "KIEN XUONG", "TIEN HAI", "DONG HUNG")),
    "TNG": ("Thái Nguyên", ("THAI NGUYEN", "SONG CONG", "PHO YEN")),
    "TH": ("Thanh Hóa", ("THANH HOA", "SAM SON", "BIM SON", "NGHI SON")),
    "TTH": ("Thừa Thiên Huế", ("THUA THIEN HUE", "TP HUE", "HUE", "HUONG THUY", "HUONG TRA")),
    "TG": ("Tiền Giang", ("TIEN GIANG", "MY THO", "GO CONG", "CAI LAY", "CAI BE")),
    "TV": ("Trà Vinh", ("TRA VINH", "DUYEN HAI", "CANG LONG", "CUU LONG")),
    "TQ": ("Tuyên Quang", ("TUYEN QUANG", "SON DUONG", "HAM YEN")),
    "VL": ("Vĩnh Long", ("VINH LONG", "BINH MINH", "LONG HO", "CUU LONG")),
    "VP": ("Vĩnh Phúc", ("VINH PHUC", "VINH YEN", "PHUC YEN", "BINH XUYEN")),
    "YB": ("Yên Bái", ("YEN BAI", "NGHIA LO", "TRAN YEN")),
}

# Exact CQT codes from select[name="cqt"] on https://www.gdt.gov.vn/wps/portal/Home/nt/xc
PROVINCE_TO_GDT_CQT: dict[str, str] = {
    "HN": "101",
    "HCM": "701",
    "BRVT": "717",
    "BD": "711",
    "BN": "223",
    "BG": "221",
    "CB": "203",
    "CM": "823",
    "BL": "821",
    "CT": "815",
    "HGI": "816",
    "ST": "819",
    "DN": "501",
    "QNAM": "503",
    "DL": "605",
    "PY": "509",
    "DT": "803",
    "TG": "807",
    "BP": "707",
    "DNAI": "713",
    "DB": "301",
    "BDINH": "507",
    "GL": "603",
    "HT": "405",
    "HD": "107",
    "HP": "103",
    "HY": "109",
    "TB": "115",
    "TTH": "411",
    "LD": "703",
    "DNO": "606",
    "LS": "209",
    "LCH": "302",
    "LCA": "205",
    "YB": "213",
    "ND": "113",
    "NB": "117",
    "HNAM": "111",
    "NA": "403",
    "VP": "219",
    "PT": "217",
    "QNG": "505",
    "KT": "601",
    "QNI": "225",
    "QB": "407",
    "QT": "409",
    "KH": "511",
    "NT": "705",
    "SL": "303",
    "TN": "709",
    "LA": "801",
    "TNG": "215",
    "BK": "207",
    "TH": "401",
    "TQ": "211",
    "HG": "201",
    "VL": "809",
    "BTRE": "811",
    "TV": "817",
}

_WHITESPACE_RE = re.compile(r"\s+")
_NON_DIGIT_RE = re.compile(r"\D+")
_NON_ALNUM_RE = re.compile(r"[^A-Z0-9]+")
_CLEAN_ALPHA_RE = re.compile(r"[^A-Z0-9\s]")


def normalize_vn_name(name: str) -> str:
    """Normalize Vietnamese full name in Unicode NFC uppercase with single spaces."""
    if not name:
        return ""
    nfc = unicodedata.normalize("NFC", name.strip())
    collapsed = _WHITESPACE_RE.sub(" ", nfc)
    return collapsed.upper()


def to_ascii_vn(text: str) -> str:
    """Fold Vietnamese diacritics (including Đ/đ) into clean uppercase ASCII."""
    if not text:
        return ""
    replaced = text.replace("Đ", "D").replace("đ", "d")
    folded = unidecode(unicodedata.normalize("NFC", replaced)).upper()
    cleaned = _CLEAN_ALPHA_RE.sub(" ", folded)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def sanitize_id_number(raw_id: str | None) -> str:
    """Keep digits only for CMND (9 digits) or CCCD (12 digits)."""
    if not raw_id:
        return ""
    return _NON_DIGIT_RE.sub("", raw_id)[:12]


def sanitize_identity_or_passport(raw_doc: str | None) -> str:
    """
    Sanitize document ID for GDT exit portal field `giayTo`
    (supports 9-digit CMND, 12-digit CCCD, or alphanumeric US/VN Passport number).
    """
    if not raw_doc:
        return ""
    return _NON_ALNUM_RE.sub("", raw_doc.strip().upper())[:20]


def get_gdt_cqt_code(province_code: str | None) -> str:
    if not province_code:
        return ""
    return PROVINCE_TO_GDT_CQT.get(province_code.strip().upper(), "")


def get_province_label(province_code: str | None) -> str:
    if not province_code:
        return ""
    item = PROVINCE_TAX_KEYWORDS.get(province_code.strip().upper())
    return item[0] if item else ""


def matches_province(tax_office: str, province_code: str | None) -> bool:
    """Check whether a GDT Tax Office string belongs to the selected province/city."""
    if not province_code:
        return True
    code = province_code.strip().upper()
    entry = PROVINCE_TAX_KEYWORDS.get(code)
    if not entry:
        return True
    ascii_office = to_ascii_vn(tax_office)
    if not ascii_office:
        return False
    return any(keyword in ascii_office for keyword in entry[1])


def score_taxpayer_match(
    record_name: str,
    record_tax_office: str,
    query_name: str,
    province_code: str | None = None,
) -> dict[str, bool | int]:
    """
    Compute match confidence between user's query and a GDT taxpayer row.
    Handles both diacritic and non-diacritic user input cleanly.
    """
    norm_record_unicode = normalize_vn_name(record_name)
    norm_query_unicode = normalize_vn_name(query_name)

    ascii_record = to_ascii_vn(record_name)
    ascii_query = to_ascii_vn(query_name)

    exact_unicode = bool(norm_record_unicode and norm_record_unicode == norm_query_unicode)
    exact_ascii = bool(ascii_record and ascii_record == ascii_query)
    token_overlap = bool(
        ascii_query
        and ascii_record
        and all(tok in ascii_record.split() for tok in ascii_query.split())
    )
    province_ok = matches_province(record_tax_office, province_code)

    score = 0
    if exact_unicode:
        score += 60
    elif exact_ascii:
        score += 50
    elif token_overlap:
        score += 30

    if province_code:
        score += 40 if province_ok else -20

    return {
        "score": max(0, min(100, score)),
        "exact_name": exact_unicode or exact_ascii,
        "province_matched": province_ok,
    }
