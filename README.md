[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Snofux/gacha-collection)
# Gacha Collection — kit indépendant (version pilote)

## Déploiement
Publier les fichiers de ce dossier dans un nouveau dépôt GitHub public (ne jamais publier de secrets). Pour créer le bouton, remplacer `PROPRIETAIRE/DEPOT` dans ce lien :

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/PROPRIETAIRE/DEPOT)

Dans Cloudflare, vérifier la création de la base D1 et la liaison DB. Si le déploiement demande un ID D1, créer la base et renseigner `database_id` dans wrangler.jsonc. Exécuter la migration `migrations/0001_initial.sql` dans la console D1 ou via `npm install` puis `npm run db:init` après connexion Wrangler (`npx wrangler login`). Vérifier le cron horaire. Le bouton ne dispense pas de ces vérifications.

## Twitch
Créer une application confidentielle sur https://dev.twitch.tv/console/apps avec URL de redirection exacte `https://VOTRE-WORKER.workers.dev/auth/callback`. Dans les paramètres du Worker, ajouter les variables TWITCH_CHANNEL_LOGIN (pseudo Twitch en minuscules), TWITCH_CLIENT_ID, GACHA_REWARD_TITLE (Machine Gacha par défaut), GACHA_WEIGHTS (optionnel, tableau JSON de 10 poids, par défaut égaux). Ajouter en tant que secrets TWITCH_CLIENT_SECRET, TWITCH_EVENTSUB_SECRET (chaîne aléatoire ASCII de 32 à 64 caractères), ALBUM_API_KEY (clé aléatoire), TOKEN_ENCRYPTION_KEY (32 octets aléatoires encodés en base64). Générer les clés localement avec `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` séparément pour chaque secret aléatoire. Ne jamais les mettre dans StreamElements. Ouvrir `/auth/start` sur son Worker, autoriser Twitch, vérifier que les deux abonnements EventSub sont acceptés. Créer la récompense de points de chaîne Machine Gacha (ou le titre choisi), sans paiement réel.

## StreamElements et OBS
Créer deux widgets personnalisés, Machine et Album. Copier les quatre fichiers HTML/CSS/JS/FIELDS du dossier correspondant dans chaque onglet. Enregistrer, renseigner l'URL de son Worker dans les deux widgets, importer ses propres images et sons. Dans Machine, utiliser exactement le même titre de récompense que dans Twitch et le Worker. Les lots 1 à 10 doivent correspondre aux images 1 à 10 de l'Album. Les probabilités réelles sont exclusivement définies par GACHA_WEIGHTS côté Worker. Ajouter les liens d'overlay à OBS (source navigateur). Désactiver les modes test pour vérifier une vraie utilisation de points puis !collection. L'album reste réservé côté serveur 15 secondes, même si affichage plus court ; cooldown individuel 30 secondes. Administration : /admin, clé ALBUM_API_KEY.

## Limites
Version pilote non déployée ni testée avec Twitch/OBS réels. Le schéma SQL a été reconstruit à partir des requêtes du Worker fourni. Les widgets sont adaptés d'archives précédentes, pas une exportation garantie de la dernière machine en production. Les images personnelles ne sont pas incluses. Les routes publiques de lecture et de file d'attente reprennent le fonctionnement original : ne pas publier les liens d'overlay inutilement. Un seul overlay Album actif est recommandé. Aucun compte ni donnée de l'installation originale n'est inclus.
