"""Demo UI: upload photos + transcript/voice note -> filled checklist with evidence, status colours, flags.
User can correct a field or add a photo -> re-run merge (minimum goal #4). Run: streamlit run app/streamlit_app.py"""
import streamlit as st

st.set_page_config(page_title="Site Visit Copilot", layout="wide")
st.title("Site Visit Copilot")
st.info("TODO: wire to copilot.orchestrator.run - left: inputs, middle: checklist by block/segment, right: flags + evidence")
