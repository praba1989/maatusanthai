"""The account that Google Play's reviewers log in with. It needs no code by WhatsApp.

It sees only made-up posts (core/demo_data.py), and nobody else sees those.

The number and the PIN are typed at the prompt, so they are never in the shell history or a log.
Run it again with the same number to choose a new PIN; that also unlocks it after five wrong PINs.
"""

import getpass

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts import pin_service, profile
from accounts.models import AccountType, Language, User
from accounts.otp_service import require_phone
from core import audit, demo_data
from core.errors import ApiError


class Command(BaseCommand):
    help = "Create the demo account for app store reviewers, or give it a new PIN."

    def handle(self, *args: object, **options: object) -> None:
        try:
            phone = require_phone(input("Mobile number (one that you own): "))
            pin = getpass.getpass("4-digit PIN: ").strip()
            if len(pin) != 4 or not pin.isascii() or not pin.isdigit():
                raise CommandError("The PIN must have 4 digits.")
            if pin != getpass.getpass("PIN again: ").strip():
                raise CommandError("The PINs do not match.")
            user_id, created = _save(phone, pin)
        except ApiError as exc:
            detail = exc.detail
            raise CommandError(str(detail["message"] if isinstance(detail, dict) else detail)) from None
        done = "created" if created else "has the new PIN"
        self.stdout.write(self.style.SUCCESS(f"Demo account #{user_id} {done}."))


@transaction.atomic
def _save(phone: str, pin: str) -> tuple[int, bool]:
    user = User.objects.select_for_update().filter(phone=phone).first()
    created = user is None
    if user is None:
        user = User(phone=phone)
    elif not user.is_demo:
        # Never take over the account of a real person.
        raise CommandError("This number already has a normal account. Use another number.")
    village = demo_data.village()
    if village is None:
        raise CommandError("There are no villages yet. Load the places first.")
    user.is_demo = True
    user.name = "Demo account"
    user.language = Language.ENGLISH
    user.account_type = AccountType.FARMER
    profile.set_location(
        user, village.taluk.district.state_id, village.taluk.district_id, village.taluk_id, village.pk
    )
    user.save()
    profile.complete_if_ready(user)
    pin_service.clear_pin(user)
    pin_service.set_pin(user.pk, pin)
    demo_data.fill(user, village)
    audit.record(None, "user.demo_account", target_type="user", target_id=user.pk, data={"created": created})
    return user.pk, created
