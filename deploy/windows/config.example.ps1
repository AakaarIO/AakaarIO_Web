# Copy to config.ps1 (git-ignored) and edit. Returned as a hashtable.
@{
    # Where people open the app, and where the browser calls the API.
    # The web app also proxies /api to the backend, so ApiUrl may be the same
    # origin as PublicUrl (no CORS) or a separate host such as api.<domain>.
    PublicUrl  = 'https://aakaario.com'
    ApiUrl     = 'https://api.aakaario.com'

    # Local listeners. Only the tunnel connects to these; never 0.0.0.0.
    Bind       = '127.0.0.1'
    WebPort    = 8080
    ApiPort    = 8000

    # Keep 1 without Redis: rate limits are counted in memory per process.
    ApiWorkers = 1

    # Cloudflare Tunnel config (see cloudflared\config.example.yml).
    TunnelConfig = "$env:USERPROFILE\.cloudflared\aakaario.yml"

    # Optional: send www.<domain> to the main domain (empty = serve both).
    CanonicalHost = 'aakaario.com'
}
