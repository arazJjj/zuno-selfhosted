package chat.stoat.api.routes.microservices.health

import chat.stoat.core.model.schemas.HealthNotice

// Zuno: Stoat's global status service is not relevant to a self-hosted Zuno server.
@Suppress("RedundantSuspendModifier")
suspend fun healthCheck(): HealthNotice = HealthNotice()
