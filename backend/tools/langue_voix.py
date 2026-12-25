"""Dans quelle langue est cette phrase, et quelle voix neuronale la lit ? Sans bibliothèque : l'écriture d'abord, puis les petits mots."""
from __future__ import annotations

import re

# langue → (voix féminine, voix masculine), une vraie voix native pour chaque langue
VOICES = {
    "fr": ("fr-FR-VivienneMultilingualNeural", "fr-FR-RemyMultilingualNeural"), "en": ("en-US-AvaMultilingualNeural", "en-US-AndrewMultilingualNeural"),
    "es": ("es-ES-ElviraNeural", "es-ES-AlvaroNeural"), "de": ("de-DE-SeraphinaMultilingualNeural", "de-DE-FlorianMultilingualNeural"),
    "it": ("it-IT-ElsaNeural", "it-IT-GiuseppeMultilingualNeural"), "pt": ("pt-BR-ThalitaMultilingualNeural", "pt-BR-AntonioNeural"),
    "nl": ("nl-NL-ColetteNeural", "nl-NL-MaartenNeural"), "pl": ("pl-PL-ZofiaNeural", "pl-PL-MarekNeural"), "tr": ("tr-TR-EmelNeural", "tr-TR-AhmetNeural"),
    "ro": ("ro-RO-AlinaNeural", "ro-RO-EmilNeural"), "sv": ("sv-SE-SofieNeural", "sv-SE-MattiasNeural"), "da": ("da-DK-ChristelNeural", "da-DK-JeppeNeural"),
    "nb": ("nb-NO-PernilleNeural", "nb-NO-FinnNeural"), "fi": ("fi-FI-NooraNeural", "fi-FI-HarriNeural"), "cs": ("cs-CZ-VlastaNeural", "cs-CZ-AntoninNeural"),
    "hu": ("hu-HU-NoemiNeural", "hu-HU-TamasNeural"), "id": ("id-ID-GadisNeural", "id-ID-ArdiNeural"), "vi": ("vi-VN-HoaiMyNeural", "vi-VN-NamMinhNeural"),
    "ru": ("ru-RU-SvetlanaNeural", "ru-RU-DmitryNeural"), "uk": ("uk-UA-PolinaNeural", "uk-UA-OstapNeural"), "bg": ("bg-BG-KalinaNeural", "bg-BG-BorislavNeural"),
    "el": ("el-GR-AthinaNeural", "el-GR-NestorasNeural"), "ar": ("ar-SA-ZariyahNeural", "ar-SA-HamedNeural"), "fa": ("fa-IR-DilaraNeural", "fa-IR-FaridNeural"),
    "ur": ("ur-PK-UzmaNeural", "ur-PK-AsadNeural"), "he": ("he-IL-HilaNeural", "he-IL-AvriNeural"), "hi": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "bn": ("bn-IN-TanishaaNeural", "bn-IN-BashkarNeural"), "ta": ("ta-IN-PallaviNeural", "ta-IN-ValluvarNeural"), "te": ("te-IN-ShrutiNeural", "te-IN-MohanNeural"),
    "th": ("th-TH-PremwadeeNeural", "th-TH-NiwatNeural"), "ka": ("ka-GE-EkaNeural", "ka-GE-GiorgiNeural"),
    "ja": ("ja-JP-NanamiNeural", "ja-JP-KeitaNeural"), "ko": ("ko-KR-SunHiNeural", "ko-KR-InJoonNeural"), "zh": ("zh-CN-XiaoxiaoNeural", "zh-CN-YunxiNeural"),
}
SCRIPTS = [("ja", r"[\u3040-\u30ff]"), ("ko", r"[\uac00-\ud7af]"), ("zh", r"[\u4e00-\u9fff]"), ("he", r"[\u0590-\u05ff]"), ("ur", r"[\u0679\u0688\u0691\u06ba\u06d2]"),
           ("fa", r"[\u067e\u0686\u0698\u06af]"), ("ar", r"[\u0600-\u06ff]"), ("hi", r"[\u0900-\u097f]"), ("bn", r"[\u0980-\u09ff]"), ("ta", r"[\u0b80-\u0bff]"),
           ("te", r"[\u0c00-\u0c7f]"), ("th", r"[\u0e00-\u0e7f]"), ("ka", r"[\u10a0-\u10ff]"), ("el", r"[\u0370-\u03ff]"), ("uk", r"[іїєґ]"), ("bg", r"\b(?:това|съм|какво|ще|къде)\b"),
           ("ru", r"[\u0400-\u04ff]")]
WORDS = {
    "fr": "le la les et est des un une du que qui pour dans pas ce il elle vous tu je sur avec sont au mais ou où nous c'est ça oui bonjour merci comment j'ai suis",
    "en": "the and is are you of to in that it with for this what how your was be have not on i my can hello thanks we they will would",
    "es": "el los las y es una que en por para con no se como está hola gracias muy pero qué yo tú lo su más eres soy bien esta",
    "de": "der die das und ist ein eine nicht ich du sie es mit für auf wie was wir zu den hallo danke sehr aber auch im bin bist von",
    "it": "il lo gli e è una che di per con non sono come ciao grazie molto ma io tu questo della sei più cosa bene nel",
    "pt": "o os as e é uma que em para com não você como olá obrigado obrigada muito mas eu isso do da está são mais bem",
    "nl": "de het een en is niet ik je jij van dat met voor op hoe wat hallo dank maar zijn ook we bent goed",
    "pl": "i jest nie to się na w z że jak co cześć dziękuję ale jestem tak do czy bardzo ty",
    "tr": "ve bir bu da de için ile ne nasıl merhaba teşekkür ederim ama ben sen çok değil var mı iyi",
    "ro": "și este un o nu ce cu pentru în salut mulțumesc dar eu tu sunt foarte cum bine din care",
    "sv": "och är ett en inte jag du det att som hej tack men på för med hur vad mycket",
    "da": "og er et en ikke jeg du det at som hej tak men på for med hvordan hvad meget af",
    "nb": "og er et en ikke jeg du det at som hei takk men på for med hvordan hva mye av",
    "fi": "ja on ei se että hei kiitos mutta minä sinä miten mitä hyvin tämä olen olet kuin",
    "cs": "a je to se na v že ahoj děkuji ale já ty jak co velmi jsem jsi není pro",
    "hu": "és egy nem az hogy szia köszönöm de én te hogyan mit nagyon vagyok van ez is",
    "id": "dan yang di ini itu tidak saya kamu untuk dengan halo terima kasih tapi apa bagaimana sangat adalah",
    "vi": "và là của không tôi bạn cho với xin chào cảm ơn nhưng gì như thế nào rất có",
}
SETS = {k: set(v.split()) for k, v in WORDS.items()}
MARKS = {"fr": "çœùêâîôû", "es": "ñ¿¡", "de": "ß", "pt": "ãõ", "pl": "łąęśżźćń", "tr": "ğış", "ro": "țșă", "cs": "řěůž", "hu": "őű", "vi": "ơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệ", "sv": "", "da": "æø", "nb": "æø"}


def detect(text: str, default: str = "fr") -> str:
    """Code de langue. Dans le doute (phrase très courte, nom propre), on garde `default` : la voix ne change pas pour rien."""
    t = text.lower()
    letters = sum(c.isalpha() for c in t) or 1
    for code, rx in SCRIPTS:
        n = len(re.findall(rx, t))
        if n and sum(1 for c in t if c.isalpha() and ord(c) > 0x36F) / letters > 0.35:
            if code == "zh" and re.search(SCRIPTS[0][1], t):
                return "ja"
            return code
    words = re.findall(r"[^\W\d_]+(?:'[^\W\d_]+)?", t.replace("’", "'"))
    score = {k: sum(w in s for w in words) + 1.5 * sum(c in MARKS.get(k, "") for c in t if ord(c) > 127) for k, s in SETS.items()}
    best = max(score, key=lambda k: (score[k], k == default))
    return best if score[best] >= 2 and score[best] >= score.get(default, 0) + 1 else default


def voice_for(text: str, voice: str, hint: str = "") -> str:
    """La voix choisie si elle parle la langue du texte, sinon une voix native du même genre."""
    base = voice.split("-")[0].lower() or "fr"
    code = detect(text, hint if hint in VOICES else base if base in VOICES else "fr")
    if code == base or code not in VOICES:
        return voice
    if "Multilingual" in voice and code in ("fr", "en", "de", "es", "it", "pt"):
        return voice      # ces voix parlent déjà ces langues : le personnage garde son timbre
    male = {v[1] for v in VOICES.values()} | {"fr-FR-HenriNeural", "fr-CA-AntoineNeural", "fr-CA-JeanNeural", "fr-BE-GerardNeural", "fr-CH-FabriceNeural", "en-US-GuyNeural", "en-US-BrianMultilingualNeural", "en-GB-RyanNeural"}
    return VOICES[code][1 if voice in male else 0]
