"""Isolated Playwright service. Never enable these overrides in the application."""
from time import sleep

from agent import orchestrator
from main import app


def registry(crn):
    sleep(0.9)
    return {
        "company_name": "Orchard Test Ltd", "crn": crn,
        "pscs": [{"name": "Alex Example", "natures_of_control": ["ownership-of-shares-50-to-75-percent"]}],
        "filing_count": 12,
    }


orchestrator.fetch_company_full = registry
orchestrator.query_ofac = lambda name: ("unavailable", "Offline fixture")
