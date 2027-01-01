'use strict';

/**
 * The note under "Web instance" in the instance settings (#997): which web
 * instances other Aura instances already use, and why they cannot be chosen
 * here. Answered for the admin's `textSendTo` (`{ text, style }`), in the
 * system language.
 */

const TEXTS = {
    en: {
        taken: (list) => `Cannot be chosen here: ${list}.`,
        why: 'A web instance serves one Aura instance under /aura/. For this instance add another web instance (e.g. web.1 on its own port), or leave the field empty - then Aura opens its own port.',
        chosen: (web, other) =>
            `${web} is already used by ${other}: this instance would not be reached there. Choose another web instance.`,
    },
    de: {
        taken: (list) => `Hier nicht wählbar: ${list}.`,
        why: 'Eine Web-Instanz liefert genau eine Aura-Instanz unter /aura/ aus. Für diese Instanz eine weitere Web-Instanz anlegen (z. B. web.1 auf eigenem Port) oder das Feld leer lassen – dann öffnet Aura einen eigenen Port.',
        chosen: (web, other) =>
            `${web} nutzt bereits ${other}: Diese Instanz wäre dort nicht erreichbar. Bitte eine andere Web-Instanz wählen.`,
    },
    ru: {
        taken: (list) => `Здесь нельзя выбрать: ${list}.`,
        why: 'Веб-экземпляр обслуживает только один экземпляр Aura под /aura/. Для этого экземпляра добавьте ещё один веб-экземпляр (например, web.1 на своём порту) или оставьте поле пустым — тогда Aura откроет собственный порт.',
        chosen: (web, other) =>
            `${web} уже использует ${other}: этот экземпляр там будет недоступен. Выберите другой веб-экземпляр.`,
    },
    pt: {
        taken: (list) => `Não pode ser escolhida aqui: ${list}.`,
        why: 'Uma instância web serve apenas uma instância do Aura em /aura/. Para esta instância adicione outra instância web (ex. web.1 na sua própria porta) ou deixe o campo vazio - então o Aura abre uma porta própria.',
        chosen: (web, other) =>
            `${web} já é usada por ${other}: esta instância não seria acessível aí. Escolha outra instância web.`,
    },
    nl: {
        taken: (list) => `Hier niet te kiezen: ${list}.`,
        why: 'Een webinstantie bedient precies één Aura-instantie onder /aura/. Voeg voor deze instantie een extra webinstantie toe (bijv. web.1 op een eigen poort) of laat het veld leeg - dan opent Aura een eigen poort.',
        chosen: (web, other) =>
            `${web} wordt al gebruikt door ${other}: deze instantie zou daar niet bereikbaar zijn. Kies een andere webinstantie.`,
    },
    fr: {
        taken: (list) => `Impossible à choisir ici : ${list}.`,
        why: "Une instance web ne sert qu'une seule instance Aura sous /aura/. Pour cette instance, ajoutez une autre instance web (p. ex. web.1 sur son propre port) ou laissez le champ vide - Aura ouvre alors son propre port.",
        chosen: (web, other) =>
            `${web} est déjà utilisée par ${other} : cette instance n'y serait pas accessible. Choisissez une autre instance web.`,
    },
    it: {
        taken: (list) => `Non selezionabile qui: ${list}.`,
        why: "Un'istanza web serve una sola istanza Aura sotto /aura/. Per questa istanza aggiungere un'altra istanza web (es. web.1 su una porta propria) o lasciare il campo vuoto - allora Aura apre una porta propria.",
        chosen: (web, other) =>
            `${web} è già usata da ${other}: questa istanza lì non sarebbe raggiungibile. Scegliere un'altra istanza web.`,
    },
    es: {
        taken: (list) => `No se puede elegir aquí: ${list}.`,
        why: 'Una instancia web sirve una sola instancia de Aura bajo /aura/. Para esta instancia añada otra instancia web (p. ej. web.1 en su propio puerto) o deje el campo vacío: entonces Aura abre un puerto propio.',
        chosen: (web, other) =>
            `${web} ya la usa ${other}: esta instancia no sería accesible allí. Elija otra instancia web.`,
    },
    pl: {
        taken: (list) => `Nie można tu wybrać: ${list}.`,
        why: 'Instancja web obsługuje dokładnie jedną instancję Aura pod /aura/. Dla tej instancji dodaj kolejną instancję web (np. web.1 na własnym porcie) albo zostaw pole puste - wtedy Aura otworzy własny port.',
        chosen: (web, other) =>
            `${web} jest już używana przez ${other}: ta instancja nie byłaby tam osiągalna. Wybierz inną instancję web.`,
    },
    uk: {
        taken: (list) => `Тут не можна вибрати: ${list}.`,
        why: 'Веб-екземпляр обслуговує лише один екземпляр Aura під /aura/. Для цього екземпляра додайте ще один веб-екземпляр (наприклад, web.1 на власному порту) або залиште поле порожнім — тоді Aura відкриє власний порт.',
        chosen: (web, other) =>
            `${web} уже використовує ${other}: цей екземпляр там буде недоступний. Виберіть інший веб-екземпляр.`,
    },
    'zh-cn': {
        taken: (list) => `此处不可选择：${list}。`,
        why: '一个 Web 实例只在 /aura/ 下提供一个 Aura 实例。请为此实例添加另一个 Web 实例（例如在独立端口上的 web.1），或将此字段留空——此时 Aura 会打开自己的端口。',
        chosen: (web, other) => `${web} 已被 ${other} 使用：此实例在那里将无法访问。请选择其他 Web 实例。`,
    },
};
const BY = {
    en: (web, other) => `${web} (used by ${other})`,
    de: (web, other) => `${web} (nutzt ${other})`,
    ru: (web, other) => `${web} (использует ${other})`,
    pt: (web, other) => `${web} (usada por ${other})`,
    nl: (web, other) => `${web} (gebruikt door ${other})`,
    fr: (web, other) => `${web} (utilisée par ${other})`,
    it: (web, other) => `${web} (usata da ${other})`,
    es: (web, other) => `${web} (usada por ${other})`,
    pl: (web, other) => `${web} (używa ${other})`,
    uk: (web, other) => `${web} (використовує ${other})`,
    'zh-cn': (web, other) => `${web}（${other} 使用中）`,
};

/** What changes for the devices once they come through this web instance. */
const MOVE = {
    en: {
        https: (web) =>
            `${web} uses HTTPS: after the own port is switched off, every device has to trust its certificate. Open the new address once on each device first.`,
        login: (web) =>
            `${web} asks for a login: devices without a keyboard (wall tablets, kiosks) then stop at the login page. For them use a web instance without a login.`,
    },
    de: {
        https: (web) =>
            `${web} nutzt HTTPS: Nach dem Abschalten des eigenen Ports muss jedes Gerät dem Zertifikat vertrauen. Die neue Adresse vorher auf jedem Gerät einmal öffnen.`,
        login: (web) =>
            `${web} verlangt eine Anmeldung: Wand-Tablets und Kiosk-Geräte bleiben dann auf der Login-Seite stehen. Für sie eine Web-Instanz ohne Anmeldung verwenden.`,
    },
    ru: {
        https: (web) =>
            `${web} использует HTTPS: после отключения собственного порта каждое устройство должно доверять его сертификату. Сначала откройте новый адрес на каждом устройстве.`,
        login: (web) =>
            `${web} требует входа: настенные планшеты и киоски остановятся на странице входа. Для них используйте веб-экземпляр без входа.`,
    },
    pt: {
        https: (web) =>
            `${web} usa HTTPS: depois de desativar a porta própria, cada dispositivo tem de confiar no certificado. Abra antes o novo endereço uma vez em cada dispositivo.`,
        login: (web) =>
            `${web} pede início de sessão: tablets de parede e quiosques ficam parados na página de login. Para eles use uma instância web sem login.`,
    },
    nl: {
        https: (web) =>
            `${web} gebruikt HTTPS: na het uitschakelen van de eigen poort moet elk apparaat het certificaat vertrouwen. Open het nieuwe adres eerst één keer op elk apparaat.`,
        login: (web) =>
            `${web} vraagt om een login: wandtablets en kiosken blijven dan op de inlogpagina staan. Gebruik daarvoor een webinstantie zonder login.`,
    },
    fr: {
        https: (web) =>
            `${web} utilise HTTPS : une fois le port propre désactivé, chaque appareil doit faire confiance à son certificat. Ouvrez d'abord la nouvelle adresse une fois sur chaque appareil.`,
        login: (web) =>
            `${web} demande une connexion : les tablettes murales et bornes restent alors sur la page de connexion. Utilisez pour elles une instance web sans connexion.`,
    },
    it: {
        https: (web) =>
            `${web} usa HTTPS: dopo aver disattivato la porta propria ogni dispositivo deve fidarsi del certificato. Aprire prima il nuovo indirizzo una volta su ogni dispositivo.`,
        login: (web) =>
            `${web} richiede l'accesso: tablet a parete e chioschi si fermano alla pagina di login. Per questi usare un'istanza web senza login.`,
    },
    es: {
        https: (web) =>
            `${web} usa HTTPS: tras desactivar el puerto propio, cada dispositivo debe confiar en su certificado. Abra antes la nueva dirección una vez en cada dispositivo.`,
        login: (web) =>
            `${web} pide iniciar sesión: las tabletas de pared y los quioscos se quedan en la página de inicio de sesión. Para ellos use una instancia web sin inicio de sesión.`,
    },
    pl: {
        https: (web) =>
            `${web} używa HTTPS: po wyłączeniu własnego portu każde urządzenie musi ufać certyfikatowi. Najpierw otwórz nowy adres raz na każdym urządzeniu.`,
        login: (web) =>
            `${web} wymaga logowania: tablety ścienne i kioski zatrzymają się na stronie logowania. Dla nich użyj instancji web bez logowania.`,
    },
    uk: {
        https: (web) =>
            `${web} використовує HTTPS: після вимкнення власного порту кожен пристрій має довіряти сертифікату. Спочатку відкрийте нову адресу один раз на кожному пристрої.`,
        login: (web) =>
            `${web} вимагає входу: настінні планшети та кіоски зупиняться на сторінці входу. Для них використовуйте веб-екземпляр без входу.`,
    },
    'zh-cn': {
        https: (web) =>
            `${web} 使用 HTTPS：关闭自己的端口后，每台设备都必须信任其证书。请先在每台设备上打开一次新地址。`,
        login: (web) => `${web} 需要登录：墙面平板和自助终端会停在登录页面。请为它们使用无需登录的 Web 实例。`,
    },
};

const BOX = { padding: '8px 12px', borderRadius: 4, lineHeight: 1.5, marginTop: 4 };
const WARNING = { ...BOX, background: 'rgba(237, 108, 2, 0.12)', borderLeft: '4px solid #ed6c02' };
const ERROR = { ...BOX, background: 'rgba(211, 47, 47, 0.12)', borderLeft: '4px solid #d32f2f' };
const HIDDEN = { display: 'none' };

/**
 * @param {object} p parameters
 * @param {Map<string, string>} p.taken web instance → the Aura instance that uses it
 * @param {string} [p.chosen] the web instance currently chosen in the form
 * @param {string} [p.lang] system language
 * @param {boolean} [p.https] the chosen one speaks HTTPS (a certificate exception counts per port)
 * @param {boolean} [p.login] the chosen one asks for a login, the own port in use does not
 * @returns {{ text: string, style: Record<string, string|number>, icon?: string }} the admin's textSendTo answer
 */
function webInstanceNote({ taken, chosen, lang, https, login }) {
    const t = TEXTS[lang || 'en'] || TEXTS.en;
    const by = BY[lang || 'en'] || BY.en;
    const move = MOVE[lang || 'en'] || MOVE.en;
    const hints = chosen ? [https && move.https(chosen), login && move.login(chosen)].filter(Boolean) : [];
    if (!taken || !taken.size) {
        return hints.length ? { text: `⚠ ${hints.join(' ')}`, style: WARNING } : { text: '', style: HIDDEN };
    }
    if (chosen && taken.has(chosen)) {
        return { text: `⛔ ${t.chosen(chosen, taken.get(chosen))} ${t.why}`, style: ERROR };
    }
    const list = [...taken.entries()]
        .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
        .map(([web, other]) => by(web, other))
        .join(', ');
    return { text: `⚠ ${[...hints, t.taken(list), t.why].join(' ')}`, style: WARNING };
}

module.exports = { webInstanceNote };
