# Unshell investigation service

See the [root guide](../README.md) for environment setup, provider choices, limitations and verification. Install requirements-runtime.txt for the active pipeline. The larger requirements.txt includes optional research dependencies.

Express is the trusted caller. Keep FastAPI private. Run a single worker so progress requests reach the same in-memory job table. The registry flow fetches Companies House data, expands registered corporate controllers, resolves ownership paths, scores the graph, checks the local OFAC snapshot and compiles the result. The PDF path joins the same flow after extraction. Supplemental evidence must match a company in the supplied prior case.

Run `python -m pytest -q` from this directory with pytest and httpx installed. The automated suite uses test doubles. To manually evaluate a specific authorized PDF with configured external providers, run `python -m tests.run_pdf_tests path/to/file.pdf`.
