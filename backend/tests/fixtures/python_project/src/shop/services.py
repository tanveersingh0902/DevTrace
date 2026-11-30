import functools
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .models import Cart


def load(item_id):
    return {"id": item_id}


@functools.lru_cache(maxsize=8)
def price(item_id):
    return load(item_id)["id"] * 2


class Checkout:
    TAX = 0.2

    def __init__(self, cart):
        self.cart = cart

    def total(self):
        return self.subtotal() * (1 + self.TAX)

    def subtotal(self):
        return sum(price(i) for i in self.cart)


def checkout(cart):
    return Checkout(cart).total()
