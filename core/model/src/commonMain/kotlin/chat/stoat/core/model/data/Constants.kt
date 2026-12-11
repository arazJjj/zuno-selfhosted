package chat.stoat.core.model.data

/*
 * Zuno: the ONE place to change which server the app talks to.
 * Change ZUNO_HOST (no scheme, no trailing slash) e.g. to "zunochat.dpdns.org"
 * and every endpoint below follows it.
 */
const val ZUNO_HOST = "zunochat-iylw.onrender.com"
const val ZUNO_ORIGIN = "https://" + ZUNO_HOST

const val STOAT_BASE = ZUNO_ORIGIN + "/api"
const val STOAT_SUPPORT = ZUNO_ORIGIN
const val STOAT_MARKETING = ZUNO_ORIGIN
const val STOAT_FILES = ZUNO_ORIGIN + "/autumn"
const val STOAT_PROXY = ZUNO_ORIGIN + "/january"
const val STOAT_WEB_APP = ZUNO_ORIGIN
const val STOAT_BETA_WEB_APP = ZUNO_ORIGIN
const val STOAT_INVITES = ZUNO_ORIGIN + "/invite"
const val STOAT_WEBSOCKET = "wss://" + ZUNO_HOST + "/ws"
const val STOAT_CHANGELOG = ZUNO_ORIGIN
const val GIFBOX_RPC = "https://rpc.gifbox.me"
const val GIFBOX_SITE = "https://gifbox.me"
const val GIFBOX_ADMIN = "https://admin.gifbox.me"
