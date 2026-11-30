import flask

app = flask.Flask(__name__)


@app.route("/", methods=["GET", "POST"])
def index():
    return render()


def render():
    return "ok"
