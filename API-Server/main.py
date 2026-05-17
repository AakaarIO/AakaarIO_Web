import uvicorn

if __name__ == "__main__":
    reloading_dir: list = ['app']

    uvicorn.run(
        'app.cai:app',
        host="127.0.0.1",
        port=8080,
        reload_dirs=reloading_dir,
        log_level="info"
    )
