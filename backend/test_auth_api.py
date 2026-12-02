import unittest

from fastapi import HTTPException

from auth_api import SignUpRequest, _hash_password, _normalize_email, _verify_password


class AuthHelperTests(unittest.TestCase):
    def test_password_hash_verifies_without_storing_plaintext(self):
        password = "correct horse battery staple"
        stored_hash = _hash_password(password)

        self.assertNotIn(password, stored_hash)
        self.assertTrue(_verify_password(password, stored_hash))
        self.assertFalse(_verify_password("incorrect password", stored_hash))
        self.assertNotEqual(stored_hash, _hash_password(password))

    def test_email_is_normalized_and_validated(self):
        self.assertEqual(_normalize_email("  Person@Example.com "), "person@example.com")
        with self.assertRaises(HTTPException) as error:
            _normalize_email("not-an-email")
        self.assertEqual(error.exception.status_code, 422)

    def test_sign_up_requires_long_password_and_valid_role(self):
        with self.assertRaises(ValueError):
            SignUpRequest(
                name="Sample Customer",
                email="customer@example.com",
                password="short",
                role="customer",
            )
        with self.assertRaises(ValueError):
            SignUpRequest(
                name="Sample Customer",
                email="customer@example.com",
                password="long enough password",
                role="admin",
            )


if __name__ == "__main__":
    unittest.main()
