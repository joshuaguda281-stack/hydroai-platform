
from main import app

EXPECTED_ROUTES = {
    ("GET", "/api/boreholes/{borehole_id}/evidence"),
    ("GET", "/api/evidence/summary"),
    ("POST", "/api/boreholes/{borehole_id}/evidence"),
    ("PATCH", "/api/evidence/{evidence_id}/review"),
}


def main():
    print("HYDROAI EVIDENCE API ROUTE CHECK")
    print("===============================")
    print(f"Application: {app.title}")
    print(f"Version: {app.version}\n")

    schema = app.openapi()
    registered = set()

    for path, methods in schema.get("paths", {}).items():
        for method in methods:
            registered.add((method.upper(), path))

    failed = False

    for method, path in sorted(EXPECTED_ROUTES):
        if (method, path) in registered:
            print(f"PASS  {method:<5} {path}")
        else:
            print(f"FAIL  {method:<5} {path}")
            failed = True

    if failed:
        print("\nSome evidence routes are missing.")
        raise SystemExit(1)

    print("\nSUCCESS: All four evidence routes are registered.")
    print("OpenAPI schema generation: PASS")


if __name__ == "__main__":
    main()
