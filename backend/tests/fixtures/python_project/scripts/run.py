import sys
from shop import checkout
import shop.missing
import requests

if __name__ == "__main__":
    checkout(sys.argv[1:])
