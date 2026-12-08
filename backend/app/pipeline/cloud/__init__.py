"""Biblioteca na nuvem (ADR 0030): Google Drive pela API v3, com cliente próprio (`httpx2`).

Trabalho de rede, não de CPU: roda in-process na thread da lane `cloud`, sempre com timeout por
requisição. Os tokens só existem decifrados na memória; nunca vão para o log nem para a API.
"""
