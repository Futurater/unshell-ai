"""Optional manual extraction check. Only process files explicitly selected by the operator."""
import argparse
from pathlib import Path

from dotenv import load_dotenv
from agent.orchestrator import run_investigation_document


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Send selected PDFs to configured extraction providers.")
    parser.add_argument("pdfs", nargs="+", type=Path)
    args = parser.parse_args()
    load_dotenv()
    for path in args.pdfs:
        result = run_investigation_document(path.read_bytes(), path.name)
        print(path.name, result["stats"]["total_entities"], "entities", result["action_required"])
