from os.path import *
import importlib


def handler():
    pass


def run(name):
    module = importlib.import_module(name)
    getattr(module, "go")()
    join("a", "b")
    handler()


handler = None
