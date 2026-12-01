
(function () {
  "use strict";

  /* ==========================================
     API CLOUDFLARE
     ========================================== */

  let API_URL = "";

  const grid = document.getElementById("album-grid");
  const progress = document.getElementById("album-progress");
  const username = document.getElementById("album-username");
  const album = document.getElementById("album-gacha");
  const title = document.querySelector(".album-header h1");

  if (!grid || !progress || !username || !album || !title) {
    return;
  }

  const images = {};

  let activeAlbumId = null;
  let checking = false;
  let previewMode = false;
  let displayDuration = 15; // Durée choisie dans StreamElements (secondes)

  /* NOUVEAUX TEXTES PERSONNALISABLES */

  let titleText = "💜 COLLECTION GACHA 💜";
  let collectionPrefix = "Collection de";
  let progressLabel = "récompenses";

  const FADE_MS = 1000;
  let fadeOutTimer = null;
  let hideTimer = null;
  let fadeInTimer = null;
  let visibleUntil = 0;

  album.style.display = "none";
  album.style.opacity = "0";

  function cancelAnimationTimers() {
    clearTimeout(fadeOutTimer);
    clearTimeout(hideTimer);
    clearTimeout(fadeInTimer);
    fadeOutTimer = null;
    hideTimer = null;
    fadeInTimer = null;
  }

  function hideAlbumNow() {
    cancelAnimationTimers();
    album.style.opacity = "0";
    album.style.display = "none";
    activeAlbumId = null;
    visibleUntil = 0;
  }

  function fadeOutAlbum() {
    album.style.opacity = "0";
  }

  function showAlbumWithFade(data, endTime) {
    cancelAnimationTimers();
    displayCollection(data);
    album.style.transition = "none";
    album.style.opacity = "0";
    // Force le navigateur à appliquer l'état transparent avant le fondu.
    void album.offsetWidth;
    album.style.transition = "opacity 1s ease-in-out";
    fadeInTimer = setTimeout(function () {
      album.style.opacity = "1";
    }, 30);

    visibleUntil = endTime;
    const remaining = Math.max(0, endTime - Date.now());
    fadeOutTimer = setTimeout(fadeOutAlbum, Math.max(0, remaining - FADE_MS));
    hideTimer = setTimeout(hideAlbumNow, remaining);
  }

  /* ==========================================
     AFFICHAGE DE LA COLLECTION
     ========================================== */

  function displayCollection(data) {
    const quantities = {};

    for (const reward of data.rewards || []) {
      const number = Number(reward.reward_id);

      if (number >= 1 && number <= 10) {
        quantities[number] =
          Number(reward.quantity) || 0;
      }
    }

    /* TITRE PERSONNALISÉ */

    title.textContent = titleText;

    /* TEXTE AVANT LE PSEUDO PERSONNALISÉ */

    username.textContent =
      collectionPrefix + " " + data.username;

    grid.innerHTML = "";

    let unlockedCount = 0;

    for (let i = 1; i <= 10; i++) {
      const quantity = quantities[i] || 0;
      const unlocked = quantity > 0;

      if (unlocked) {
        unlockedCount++;
      }

      const card = document.createElement("div");

      card.className =
        "album-card" + (unlocked ? "" : " locked");

      /* IMAGE DE LA RÉCOMPENSE */

      if (unlocked && images[i]) {
        const img = document.createElement("img");

        img.src = images[i];
        img.alt = "Récompense " + i;

        card.appendChild(img);
      }

      /* CADENAS MASQUÉ PAR LE CSS */

      if (!unlocked) {
        const lock = document.createElement("div");

        lock.className = "lock";
        lock.textContent = "🔒";

        card.appendChild(lock);
      }

      /* NOM DE LA RÉCOMPENSE */

      const name = document.createElement("div");

      name.className = "card-name";

      name.textContent = unlocked
        ? "Récompense " + i
        : "???";

      card.appendChild(name);

      /* AUCUN COMPTEUR DE DOUBLONS */

      grid.appendChild(card);
    }

    /* TEXTE DU COMPTEUR PERSONNALISÉ */

    progress.textContent =
      unlockedCount + " / 10 " + progressLabel;

    album.style.display = "";
  }

  /* ==========================================
     ALBUM DE TEST
     ========================================== */

  function showTestAlbum() {
    showAlbumWithFade({
      username: "Collection (TEST)",

      rewards: [
        { reward_id: 1, quantity: 1 },
        { reward_id: 3, quantity: 1 },
        { reward_id: 7, quantity: 2 }
      ]
    }, Date.now() + displayDuration * 1000);
  }

  /* ==========================================
     VÉRIFICATION CLOUDFLARE
     ========================================== */

  async function checkAlbum() {
    if (previewMode || checking || !API_URL) {
      return;
    }

    checking = true;

    try {
      const response = await fetch(API_URL, {
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error(
          "Cloudflare : " + response.status
        );
      }

      const data = await response.json();

      if (previewMode) {
        return;
      }

      if (data.status !== "active") {
        // Ne pas interrompre le fondu déjà programmé.
        if (!visibleUntil || Date.now() >= visibleUntil) {
          hideAlbumNow();
        }
        return;
      }

      // Respecter la durée choisie dans StreamElements,
       // sans dépasser la fenêtre d'activité côté Cloudflare.
       const serverDuration = Number(data.duration);
       const effectiveDuration = Number.isFinite(serverDuration) && serverDuration > 0
         ? Math.min(displayDuration, serverDuration)
         : displayDuration;
       const endTime =
         (Number(data.started_at) + effectiveDuration) * 1000;

      if (Date.now() >= endTime) {
        if (!visibleUntil || Date.now() >= visibleUntil) {
          hideAlbumNow();
        }
        return;
      }

      const currentId =
        data.username + ":" + data.started_at;

      if (currentId !== activeAlbumId) {
        activeAlbumId = currentId;
        showAlbumWithFade(data, endTime);
      }

    } catch (error) {
      console.error("Album Gacha :", error);

      // Une erreur réseau temporaire ne coupe pas l'animation en cours.

    } finally {
      checking = false;
    }
  }

  /* ==========================================
     APPLICATION DES RÉGLAGES
     ========================================== */

  function applySettings(fields) {

    /* TEXTES PERSONNALISÉS */

    titleText =
      fields.albumTitleText !== undefined
        ? String(fields.albumTitleText)
        : "💜 COLLECTION GACHA 💜";

    collectionPrefix =
      fields.collectionPrefixText !== undefined
        ? String(fields.collectionPrefixText)
        : "Collection de";

    progressLabel =
      fields.progressLabelText !== undefined
        ? String(fields.progressLabelText)
        : "récompenses";

    /* TAILLES ET POSITIONS */

    const settings = {

      /* TITRE PRINCIPAL */

      "--title-size": [
        "titleSize", 38
      ],

      "--title-offset-x": [
        "titleOffsetX", 0
      ],

      "--title-offset-y": [
        "titleOffsetY", 0
      ],

      /* PSEUDO */

      "--username-size": [
        "usernameSize", 25
      ],

      "--username-offset-x": [
        "usernameOffsetX", 0
      ],

      "--username-offset-y": [
        "usernameOffsetY", 0
      ],

      /* COMPTEUR */

      "--progress-size": [
        "progressSize", 20
      ],

      "--progress-offset-x": [
        "progressOffsetX", 0
      ],

      "--progress-offset-y": [
        "progressOffsetY", 0
      ],

      /* NOMS DES RÉCOMPENSES */

      "--reward-text-size": [
        "rewardTextSize", 14
      ],

      "--reward-name-offset-x": [
        "rewardNameOffsetX", 0
      ],

      "--reward-name-offset-y": [
        "rewardNameOffsetY", 0
      ],

      /* CADENAS */

      "--lock-size": [
        "lockSize", 40
      ],

      /* MÉDAILLONS */

      "--gift-size": [
        "giftSize", 110
      ],

      /* IMAGES DES RÉCOMPENSES */

      "--reward-image-size": [
        "rewardImageSize", 115
      ],

      "--reward-image-offset-x": [
        "rewardImageOffsetX", 0
      ],

      "--reward-image-offset-y": [
        "rewardImageOffsetY", 0
      ],

      /* POSITION DE LA GRILLE */

      "--grid-offset-x": [
        "gridOffsetX", 0
      ],

      "--grid-offset-y": [
        "gridOffsetY", -8
      ],

      /* ESPACEMENT DES MÉDAILLONS */

      "--grid-gap-x": [
        "gridGapX", 14
      ],

      "--grid-gap-y": [
        "gridGapY", 22
      ]
    };

    for (
      const [cssVariable, setting]
      of Object.entries(settings)
    ) {
      const [fieldName, defaultValue] = setting;

      const rawValue = fields[fieldName];

      const value =
        rawValue === undefined ||
        rawValue === "" ||
        rawValue === null
          ? defaultValue
          : Number(rawValue);

      document.documentElement.style.setProperty(
        cssVariable,
        (
          Number.isFinite(value)
            ? value
            : defaultValue
        ) + "px"
      );
    }

    /* ==========================================
       COULEURS PERSONNALISÉES
       ========================================== */

    const colors = {
      "--album-title-color": [
        "albumTitleColor",
        "#E6F7FF"
      ],

      "--username-color": [
        "usernameColor",
        "#FFFFFF"
      ],

      "--progress-color": [
        "progressColor",
        "#BDEAFF"
      ],

      "--reward-name-color": [
        "rewardNameColor",
        "#FFFFFF"
      ],

      "--reward-name-shadow-color": [
        "rewardNameShadowColor",
        "#123D70"
      ]
    };

    for (
      const [cssVariable, setting]
      of Object.entries(colors)
    ) {
      const [fieldName, defaultValue] = setting;

      document.documentElement.style.setProperty(
        cssVariable,
        fields[fieldName] || defaultValue
      );
    }
  }

  /* ==========================================
     CHARGEMENT DU WIDGET
     ========================================== */

  window.addEventListener(
    "onWidgetLoad",
    function (obj) {

      const fields =
        obj.detail.fieldData || {};

      const base = String(fields.workerUrl || "").trim().replace(/\/+$/, "");
      API_URL = /^https:\/\//i.test(base) ? base + "/album/current" : "";
      const duration = Number(fields.displayDuration);
      displayDuration = Number.isFinite(duration) && duration >= 5 ? Math.min(15, duration) : 15;
      applySettings(fields);

      /* FOND DU TABLEAU */

      const backgroundImage =
        fields.albumBackground || "";

      if (backgroundImage) {
        album.style.backgroundImage =
          'url("' + backgroundImage + '")';

        album.style.backgroundSize = "100% 100%";
        album.style.backgroundRepeat = "no-repeat";
        album.style.backgroundPosition = "center";
        album.style.border = "none";
      }

      /* IMAGE DES MÉDAILLONS */

      const giftImage =
        fields.giftBackground || "";

      if (giftImage) {
        document.documentElement.style.setProperty(
          "--gift-background",
          'url("' + giftImage + '")'
        );
      }

      /* IMAGES DES 10 RÉCOMPENSES */

      for (let i = 1; i <= 10; i++) {
        images[i] =
          fields["image" + i] || "";
      }

      /* MODE TEST */

      previewMode =
        fields.previewAlbum === true ||
        fields.previewAlbum === "true";

      if (previewMode) {
        showTestAlbum();
      } else {
        checkAlbum();
      }

      /* ACTUALISATION AUTOMATIQUE */

      setInterval(checkAlbum, 1000);
    }
  );

})();
