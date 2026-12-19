"""Intégrations du marketplace : les services que tu utilises (Gmail, Vercel, Notion, GitHub...), branchés à l'IA
en un clic. Chaque intégration est un serveur MCP officiel ou reconnu :

- remote : serveur hébergé par le service ; relié par « mcp-remote ». Au premier lancement, ton navigateur
           s'ouvre sur la page de connexion du service (OAuth) : aucune clé à copier.
- npm / pypi / oci : serveur qui tourne sur ton PC (npx, uvx ou Docker), avec la clé que tu colles dans la fiche.
- builtin : déjà intégré à NoctysAI (onglet à ouvrir).

Champs d'une variable (env) : name, description, required, secret, default ;
  header : envoyée comme en-tête HTTP (serveurs distants), format : modèle de la valeur (« Bearer {} ») ;
  arg : passée en argument plutôt qu'en variable d'environnement ("" = argument positionnel).
Une adresse distante peut contenir {VARIABLE} : remplacée par la valeur saisie."""

G_ENV = [
    {"name": "GOOGLE_OAUTH_CLIENT_ID", "description": "Google Cloud Console → API et services → Identifiants → ID client OAuth "
     "de type « Application de bureau » (active aussi l'API voulue : Gmail, Agenda, Drive...).", "required": True, "secret": False},
    {"name": "GOOGLE_OAUTH_CLIENT_SECRET", "description": "Le code secret du même ID client.", "required": True, "secret": True},
    {"name": "OAUTHLIB_INSECURE_TRANSPORT", "description": "Autorise le retour de connexion sur ton PC (http://localhost).",
     "required": False, "secret": False, "default": "1"},
]
G_NOTE = "Google Workspace MCP : au premier usage, ton navigateur s'ouvre pour autoriser l'accès à ton compte Google."


def _google(id_, title, tool, desc, logo):
    return {"id": id_, "title": title, "category": "Google", "description": desc, "logo": logo,
            "url": "https://github.com/taylorwilsdon/google_workspace_mcp", "note": G_NOTE,
            "launch": {"kind": "pypi", "id": "workspace-mcp", "args": ["--tools", tool]}, "env": G_ENV}


def _remote(id_, title, category, url, desc, logo, site, note="", env=None):
    return {"id": id_, "title": title, "category": category, "description": desc, "logo": logo, "url": site,
            "note": note or "Connexion par ton navigateur au premier lancement (compte du service), rien à copier.",
            "launch": {"kind": "remote", "url": url}, "env": env or [], "oauth": not env}


def _npm(id_, title, category, pkg, desc, logo, site, env=None, args=None, note=""):
    return {"id": id_, "title": title, "category": category, "description": desc, "logo": logo, "url": site, "note": note,
            "launch": {"kind": "npm", "id": pkg, "args": args or []}, "env": env or []}


def _pypi(id_, title, category, pkg, desc, logo, site, env=None, args=None, note=""):
    return {"id": id_, "title": title, "category": category, "description": desc, "logo": logo, "url": site, "note": note,
            "launch": {"kind": "pypi", "id": pkg, "args": args or []}, "env": env or []}


def _key(name, desc, header=None, fmt=None, arg=None, secret=True, default=""):
    e = {"name": name, "description": desc, "required": True, "secret": secret, "default": default}
    if header:
        e["header"] = header
    if fmt:
        e["format"] = fmt
    if arg is not None:
        e["arg"] = arg
    return e


INTEGRATIONS = [
    # ---------- E-mail et Google ----------
    {"id": "email", "title": "E-mail (Gmail, Outlook, iCloud…)", "category": "Communication", "logo": "si:gmail|fav:mail.google.com",
     "description": "Lire, chercher et envoyer des e-mails avec un mot de passe d'application (IMAP/SMTP). Le plus simple pour Gmail.",
     "launch": {"kind": "builtin", "open": "ext:email"}, "env": [], "url": "",
     "note": "Déjà intégré : s'ouvre dans Extensions → E-mails."},
    _google("gmail", "Gmail", "gmail", "Recherche, lecture, brouillons, envoi, libellés et pièces jointes de ton Gmail.", "si:gmail|fav:mail.google.com"),
    _google("google-calendar", "Google Agenda", "calendar", "Événements, disponibilités et invitations de ton agenda Google.", "si:googlecalendar|fav:calendar.google.com"),
    _google("google-drive", "Google Drive", "drive", "Chercher, lire, créer et partager des fichiers dans ton Drive.", "si:googledrive|fav:drive.google.com"),
    _google("google-docs", "Google Docs", "docs", "Lire, créer et modifier des documents Google Docs.", "si:googledocs|fav:docs.google.com"),
    _google("google-sheets", "Google Sheets", "sheets", "Lire et écrire dans tes feuilles de calcul.", "si:googlesheets|fav:sheets.google.com"),
    _google("google-slides", "Google Slides", "slides", "Créer et modifier des présentations.", "si:googleslides|fav:slides.google.com"),
    _google("google-tasks", "Google Tasks", "tasks", "Tes listes de tâches Google.", "fav:tasks.google.com|si:google"),
    _google("google-forms", "Google Forms", "forms", "Créer des formulaires et lire les réponses.", "si:googleforms|fav:forms.google.com"),
    _npm("microsoft-365", "Microsoft 365 (Outlook, OneDrive, Teams)", "Communication", "@softeria/ms-365-mcp-server",
         "Mails Outlook, calendrier, OneDrive, Excel, OneNote, To Do et Teams, avec ton compte Microsoft.",
         "fav:outlook.live.com|fav:microsoft.com", "https://github.com/Softeria/ms-365-mcp-server",
         note="Connexion par code : demande à l'IA « connecte-toi à Microsoft 365 », elle te donne un code à saisir sur microsoft.com/devicelogin."),
    _npm("slack", "Slack", "Communication", "@modelcontextprotocol/server-slack", "Lire les canaux, poster, répondre et réagir dans ton espace Slack.",
         "si:slack|fav:slack.com", "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/slack",
         env=[_key("SLACK_BOT_TOKEN", "Jeton du bot (xoxb-...) : api.slack.com/apps → OAuth & Permissions."),
              _key("SLACK_TEAM_ID", "Identifiant de l'espace (commence par T).", secret=False)]),
    {"id": "telegram", "title": "Bot Telegram", "category": "Communication", "logo": "si:telegram|fav:telegram.org",
     "description": "Envoyer des messages par ton bot Telegram (connecteur API intégré).", "url": "",
     "launch": {"kind": "builtin", "open": "ext:connectors"}, "env": [], "note": "Extensions → Connecteurs API → modèle « Bot Telegram »."},
    _remote("intercom", "Intercom", "Communication", "https://mcp.intercom.com/sse", "Conversations clients, contacts et articles d'aide.",
            "si:intercom|fav:intercom.com", "https://developers.intercom.com/docs/guides/mcp"),

    # ---------- Développement et hébergement ----------
    _remote("github", "GitHub", "Développement", "https://api.githubcopilot.com/mcp/",
            "Dépôts, code, tickets, pull requests, actions et revues, via le serveur officiel de GitHub.",
            "si:github|gh:github", "https://github.com/github/github-mcp-server",
            note="Serveur officiel hébergé par GitHub.",
            env=[_key("GITHUB_TOKEN", "Jeton d'accès personnel : github.com → Settings → Developer settings → Personal access tokens.",
                      header="Authorization", fmt="Bearer {}")]),
    _npm("gitlab", "GitLab", "Développement", "@modelcontextprotocol/server-gitlab", "Projets, fichiers, tickets et merge requests GitLab.",
         "si:gitlab|fav:gitlab.com", "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/gitlab",
         env=[_key("GITLAB_PERSONAL_ACCESS_TOKEN", "Jeton : GitLab → Préférences → Jetons d'accès (portée api)."),
              _key("GITLAB_API_URL", "Adresse de l'API (à changer pour un GitLab auto-hébergé).", secret=False,
                   default="https://gitlab.com/api/v4")]),
    _remote("vercel", "Vercel", "Développement", "https://mcp.vercel.com", "Projets, déploiements, journaux, domaines et documentation Vercel.",
            "si:vercel|fav:vercel.com", "https://vercel.com/docs/mcp/vercel-mcp"),
    _npm("netlify", "Netlify", "Développement", "@netlify/mcp", "Créer, déployer et gérer des sites Netlify.",
         "si:netlify|fav:netlify.com", "https://docs.netlify.com/welcome/build-with-ai/netlify-mcp-server/"),
    _remote("cloudflare-docs", "Cloudflare (documentation)", "Développement", "https://docs.mcp.cloudflare.com/sse",
            "Toute la documentation Cloudflare, à jour.", "si:cloudflare|fav:cloudflare.com", "https://github.com/cloudflare/mcp-server-cloudflare",
            note="Sans compte."),
    _remote("cloudflare-workers", "Cloudflare Workers", "Développement", "https://bindings.mcp.cloudflare.com/sse",
            "Workers, KV, R2 et D1 de ton compte Cloudflare.", "si:cloudflareworkers|si:cloudflare", "https://github.com/cloudflare/mcp-server-cloudflare"),
    _remote("cloudflare-logs", "Cloudflare (observabilité)", "Développement", "https://observability.mcp.cloudflare.com/sse",
            "Journaux et analyses de tes Workers.", "si:cloudflare", "https://github.com/cloudflare/mcp-server-cloudflare"),
    _remote("supabase", "Supabase", "Données", "https://mcp.supabase.com/mcp", "Projets, tables, requêtes SQL, migrations et fonctions Supabase.",
            "si:supabase|fav:supabase.com", "https://supabase.com/docs/guides/getting-started/mcp"),
    _remote("neon", "Neon (Postgres)", "Données", "https://mcp.neon.tech/mcp", "Bases Postgres serverless : branches, requêtes, migrations.",
            "fav:neon.tech|fav:neon.com", "https://github.com/neondatabase/mcp-server-neon"),
    _npm("postgres", "PostgreSQL", "Données", "@modelcontextprotocol/server-postgres", "Interroger une base PostgreSQL en lecture seule.",
         "si:postgresql", "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/postgres",
         env=[_key("POSTGRES_URL", "Chaîne de connexion : postgresql://utilisateur:motdepasse@hote:5432/base", arg="")]),
    _pypi("sqlite", "SQLite", "Données", "mcp-server-sqlite", "Lire, écrire et analyser une base SQLite locale.",
          "si:sqlite", "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/sqlite",
          env=[_key("SQLITE_DB", "Chemin du fichier .db (créé s'il n'existe pas).", arg="--db-path", secret=False)]),
    _npm("mongodb", "MongoDB", "Données", "mongodb-mcp-server", "Collections, requêtes, index et Atlas.",
         "si:mongodb|fav:mongodb.com", "https://github.com/mongodb-js/mongodb-mcp-server",
         env=[_key("MDB_MCP_CONNECTION_STRING", "Chaîne de connexion mongodb:// ou mongodb+srv://")]),
    _remote("sentry", "Sentry", "Développement", "https://mcp.sentry.dev/mcp", "Erreurs, problèmes et performances de tes applications.",
            "si:sentry|fav:sentry.io", "https://docs.sentry.io/product/sentry-mcp/"),
    _remote("linear", "Linear", "Productivité", "https://mcp.linear.app/mcp", "Tickets, projets, cycles et commentaires Linear.",
            "si:linear|fav:linear.app", "https://linear.app/docs/mcp"),
    _remote("atlassian", "Jira et Confluence", "Productivité", "https://mcp.atlassian.com/v1/sse",
            "Tickets Jira et pages Confluence de ton site Atlassian.", "si:jira|si:atlassian|fav:atlassian.com",
            "https://www.atlassian.com/platform/remote-mcp-server"),
    _remote("context7", "Context7", "Développement", "https://mcp.context7.com/mcp", "Documentation à jour de milliers de bibliothèques.",
            "fav:context7.com", "https://github.com/upstash/context7", note="Sans compte."),
    _remote("deepwiki", "DeepWiki", "Développement", "https://mcp.deepwiki.com/mcp", "Pose des questions sur n'importe quel dépôt GitHub public.",
            "fav:deepwiki.com", "https://docs.devin.ai/work-with-devin/deepwiki-mcp", note="Sans compte."),
    _remote("microsoft-learn", "Microsoft Learn", "Développement", "https://learn.microsoft.com/api/mcp",
            "Documentation officielle Microsoft (Windows, .NET, Azure, PowerShell...).", "fav:learn.microsoft.com",
            "https://learn.microsoft.com/en-us/training/support/mcp", note="Sans compte."),
    _pypi("aws-docs", "AWS (documentation)", "Développement", "awslabs.aws-documentation-mcp-server",
          "Recherche et lecture de la documentation AWS.", "si:amazonwebservices|fav:aws.amazon.com",
          "https://github.com/awslabs/mcp"),
    _npm("azure", "Azure", "Développement", "@azure/mcp", "Ressources Azure : stockage, Cosmos DB, journaux, Key Vault...",
         "fav:azure.microsoft.com", "https://github.com/Azure/azure-mcp", args=["server", "start"],
         note="Utilise ta connexion Azure CLI (az login)."),
    _remote("huggingface", "Hugging Face", "IA", "https://huggingface.co/mcp", "Modèles, jeux de données, Spaces et articles du Hub.",
            "si:huggingface|lobe:huggingface-color", "https://huggingface.co/settings/mcp"),
    _npm("shopify-dev", "Shopify (développeurs)", "Commerce", "@shopify/dev-mcp", "Documentation et schémas GraphQL de Shopify.",
         "si:shopify|fav:shopify.com", "https://shopify.dev/docs/apps/build/devmcp", note="Sans compte."),

    # ---------- Paiement et commerce ----------
    _remote("stripe", "Stripe", "Commerce", "https://mcp.stripe.com", "Clients, paiements, factures, abonnements et documentation Stripe.",
            "si:stripe|fav:stripe.com", "https://docs.stripe.com/mcp"),
    _remote("paypal", "PayPal", "Commerce", "https://mcp.paypal.com/sse", "Factures, commandes, litiges et transactions PayPal.",
            "si:paypal|fav:paypal.com", "https://developer.paypal.com/tools/mcp-server/"),
    _remote("square", "Square", "Commerce", "https://mcp.squareup.com/sse", "Paiements, catalogue, clients et commandes Square.",
            "si:square|fav:squareup.com", "https://developer.squareup.com/docs/mcp"),

    # ---------- Productivité et notes ----------
    _remote("notion", "Notion", "Productivité", "https://mcp.notion.com/mcp", "Chercher, lire, créer et modifier tes pages et bases Notion.",
            "si:notion|fav:notion.so", "https://developers.notion.com/docs/mcp"),
    _remote("asana", "Asana", "Productivité", "https://mcp.asana.com/sse", "Tâches, projets, objectifs et commentaires Asana.",
            "si:asana|fav:asana.com", "https://developers.asana.com/docs/using-asanas-mcp-server"),
    _remote("monday", "monday.com", "Productivité", "https://mcp.monday.com/sse", "Tableaux, éléments et mises à jour monday.com.",
            "fav:monday.com", "https://developer.monday.com/apps/docs/mondaycom-mcp-integration"),
    _remote("todoist", "Todoist", "Productivité", "https://ai.todoist.net/mcp", "Tes tâches et projets Todoist.",
            "si:todoist|fav:todoist.com", "https://github.com/Doist/todoist-ai"),
    _npm("airtable", "Airtable", "Productivité", "airtable-mcp-server", "Bases, tables et enregistrements Airtable.",
         "si:airtable|fav:airtable.com", "https://github.com/domdomegg/airtable-mcp-server",
         env=[_key("AIRTABLE_API_KEY", "Jeton personnel : airtable.com/create/tokens.")]),
    _pypi("obsidian", "Obsidian", "Productivité", "mcp-obsidian", "Lire, chercher et modifier les notes de ton coffre Obsidian.",
          "si:obsidian|fav:obsidian.md", "https://github.com/MarkusPfundstein/mcp-obsidian",
          env=[_key("OBSIDIAN_API_KEY", "Clé du module « Local REST API » d'Obsidian (à installer dans Obsidian).")],
          note="Obsidian doit être ouvert avec le module Local REST API."),
    _npm("hubspot", "HubSpot", "Productivité", "@hubspot/mcp-server", "Contacts, entreprises, transactions et notes HubSpot.",
         "si:hubspot|fav:hubspot.com", "https://developers.hubspot.com/mcp",
         env=[_key("PRIVATE_APP_ACCESS_TOKEN", "Jeton d'une application privée HubSpot.")]),
    _remote("zapier", "Zapier (8000 applis)", "Productivité", "{ZAPIER_MCP_URL}",
            "Relie l'IA à plus de 8000 applications via les actions Zapier que tu choisis.", "si:zapier|fav:zapier.com",
            "https://zapier.com/mcp", note="Crée ton serveur sur zapier.com/mcp et colle son adresse.",
            env=[_key("ZAPIER_MCP_URL", "Adresse de ton serveur Zapier MCP (https://mcp.zapier.com/...).")]),

    # ---------- Design ----------
    _npm("figma", "Figma", "Design", "figma-developer-mcp", "Lire tes maquettes Figma (calques, styles, composants) pour les coder.",
         "si:figma|fav:figma.com", "https://github.com/GLips/Figma-Context-MCP", args=["--stdio"],
         env=[_key("FIGMA_API_KEY", "Jeton personnel : Figma → Paramètres → Sécurité → Jetons d'accès personnels.")]),
    _remote("canva", "Canva", "Design", "https://mcp.canva.com/mcp", "Créer, chercher et exporter des designs Canva.",
            "si:canva|fav:canva.com", "https://www.canva.dev/docs/connect/canva-mcp-server-setup/"),
    _remote("webflow", "Webflow", "Design", "https://mcp.webflow.com/sse", "Sites, pages et CMS Webflow.",
            "si:webflow|fav:webflow.com", "https://developers.webflow.com/data/docs/ai-tools"),
    _remote("wix", "Wix", "Design", "https://mcp.wix.com/sse", "Gérer ton site Wix et sa boutique.",
            "si:wix|fav:wix.com", "https://dev.wix.com/docs/sdk/articles/use-the-wix-mcp/about-the-wix-mcp"),

    # ---------- Web et recherche ----------
    _npm("brave-search", "Brave Search", "Web", "@brave/brave-search-mcp-server", "Recherche web, actualités, images et vidéos.",
         "si:brave|fav:brave.com", "https://github.com/brave/brave-search-mcp-server",
         env=[_key("BRAVE_API_KEY", "Clé d'API Brave Search (offre gratuite) : api-dashboard.search.brave.com.")]),
    _npm("tavily", "Tavily", "Web", "tavily-mcp", "Recherche web pensée pour les IA, extraction et exploration de sites.",
         "fav:tavily.com", "https://github.com/tavily-ai/tavily-mcp",
         env=[_key("TAVILY_API_KEY", "Clé d'API (offre gratuite) : app.tavily.com.")]),
    _remote("exa", "Exa", "Web", "https://mcp.exa.ai/mcp", "Recherche web sémantique, code et entreprises.",
            "fav:exa.ai", "https://docs.exa.ai/reference/exa-mcp", note="Sans compte pour l'usage de base."),
    _npm("firecrawl", "Firecrawl", "Web", "firecrawl-mcp", "Transforme n'importe quel site en Markdown, explore et extrait des données.",
         "fav:firecrawl.dev", "https://github.com/firecrawl/firecrawl-mcp-server",
         env=[_key("FIRECRAWL_API_KEY", "Clé d'API : firecrawl.dev.")]),
    _remote("apify", "Apify", "Web", "https://mcp.apify.com", "Des milliers de scrapers prêts à l'emploi (réseaux sociaux, Maps, e-commerce...).",
            "fav:apify.com", "https://docs.apify.com/platform/integrations/mcp"),
    _npm("youtube", "YouTube (transcriptions)", "Web", "@kimtaeyoon83/mcp-server-youtube-transcript",
         "Récupère la transcription d'une vidéo YouTube pour la résumer ou l'analyser.", "si:youtube|fav:youtube.com",
         "https://github.com/kimtaeyoon83/mcp-server-youtube-transcript", note="Sans compte."),
    _npm("google-maps", "Google Maps", "Web", "@modelcontextprotocol/server-google-maps", "Lieux, itinéraires, distances et géocodage.",
         "si:googlemaps|fav:maps.google.com", "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/google-maps",
         env=[_key("GOOGLE_MAPS_API_KEY", "Clé d'API Google Maps Platform.")]),

    # ---------- Médias et maison ----------
    _pypi("elevenlabs", "ElevenLabs", "Médias", "elevenlabs-mcp", "Voix de synthèse, clonage de voix, transcription et effets sonores.",
          "si:elevenlabs|fav:elevenlabs.io", "https://github.com/elevenlabs/elevenlabs-mcp",
          env=[_key("ELEVENLABS_API_KEY", "Clé d'API : elevenlabs.io → Profil → Clés API.")]),
    {"id": "spotify", "title": "Spotify", "category": "Médias", "logo": "si:spotify|fav:spotify.com",
     "description": "Lecteur intégré, recherche, playlists et contrôle de la lecture (déjà intégré à NoctysAI).", "url": "",
     "launch": {"kind": "builtin", "open": "spotify"}, "env": [], "note": "Bouton ♫ en haut de l'interface."},
    _remote("home-assistant", "Home Assistant", "Maison", "{HA_URL}/mcp_server/sse",
            "Piloter ta maison connectée (lumières, chauffage, scènes...).", "si:homeassistant|fav:home-assistant.io",
            "https://www.home-assistant.io/integrations/mcp_server/",
            note="Active l'intégration « Model Context Protocol Server » dans Home Assistant.",
            env=[_key("HA_URL", "Adresse de ton Home Assistant.", secret=False, default="http://homeassistant.local:8123"),
                 _key("HA_TOKEN", "Jeton d'accès longue durée (ton profil Home Assistant → Sécurité).", header="Authorization", fmt="Bearer {}")]),

    # ---------- Outils de l'IA ----------
    _npm("playwright", "Playwright", "Outils", "@playwright/mcp", "Pilote un navigateur : clics, formulaires, captures d'écran.",
         "fav:playwright.dev", "https://github.com/microsoft/playwright-mcp", note="Sans compte."),
    _npm("memory", "Mémoire en graphe", "Outils", "@modelcontextprotocol/server-memory", "Graphe de connaissances persistant (entités, relations).",
         "gh:modelcontextprotocol", "https://github.com/modelcontextprotocol/servers/tree/main/src/memory", note="Sans compte."),
    _npm("sequential-thinking", "Sequential Thinking", "Outils", "@modelcontextprotocol/server-sequential-thinking",
         "Raisonnement pas à pas révisable pour les problèmes difficiles.", "gh:modelcontextprotocol",
         "https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking", note="Sans compte."),
    _pypi("fetch", "Fetch", "Outils", "mcp-server-fetch", "Lit n'importe quelle page web et la convertit en Markdown.",
          "gh:modelcontextprotocol", "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch", note="Sans compte."),
    _pypi("time", "Heure et fuseaux", "Outils", "mcp-server-time", "Heure actuelle et conversions entre fuseaux horaires.",
          "gh:modelcontextprotocol", "https://github.com/modelcontextprotocol/servers/tree/main/src/time", note="Sans compte."),
    _pypi("git", "Git", "Outils", "mcp-server-git", "Lire, chercher et manipuler des dépôts Git locaux.",
          "si:git", "https://github.com/modelcontextprotocol/servers/tree/main/src/git", note="Sans compte."),
    _npm("filesystem", "Fichiers (workspace)", "Outils", "@modelcontextprotocol/server-filesystem",
         "Lecture et écriture de fichiers, limitées au workspace de l'agent.", "gh:modelcontextprotocol",
         "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem", args=["{workspace}"], note="Sans compte."),
]
