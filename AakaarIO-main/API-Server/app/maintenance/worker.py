# app/maintenance/worker.py — `python -m app.maintenance.worker` (MAINT_WORKER=external).
from app.maintenance.scheduler import main

if __name__ == "__main__":
    main()
