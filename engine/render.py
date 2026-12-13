"""Render a full-frame neural portrait with the offline Apple silicon runtime."""
import sys
from ampixa_talkinghead import Avatar

if __name__ == "__main__":
    photo, voice, destination, strength, lips = sys.argv[1:]
    amount = float(strength)
    avatar = Avatar(photo)
    avatar.kw["use_d_keys"] = {"exp": float(lips), "pitch": 1, "yaw": 1, "roll": 1, "t": 1}
    avatar.speak(voice, destination, head_motion=amount, gestures="auto" if amount > 0.65 else None)
