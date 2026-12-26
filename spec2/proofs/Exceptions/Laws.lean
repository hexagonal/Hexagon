import Exceptions.Bridge
namespace Laws
open Bridge
variable {E F A B C D : Type}

-- A total success conversion on a completed value only.
def convert (m : Run E F A) (f : A → B) : Run E F B :=
  next m (fun a => pureRun (f a))

theorem commute (m : Run E F A) (f : A → B) :
    capture (convert m f) = convert (capture m) (Except.map f) := by
  rcases m with ⟨tr,o⟩
  cases o <;> simp [convert,next,capture,pureRun,Except.map]

theorem liftId (x : Except D A) : x.map id = x := by cases x <;> rfl
theorem liftCompose (x : Except D A) (f : A → B) (g : B → C) :
    (x.map f).map g = x.map (g ∘ f) := by cases x <;> rfl

theorem rethrowAfterMap (r : Saved E F A) (f : A → B) :
    release (r.map f) = convert (release r) f := by
  cases r with
  | ok => rfl
  | error x => cases x <;> rfl

-- Stored-views model. Every supplied code for a D or an A is preserved.
-- These are implications from encoding compatibility, not a runtime layout.
def slot (d : D → Nat) (a : A → Nat) : Except D A → Bool × Nat
 | .error e => (false,d e)
 | .ok v => (true,a v)
theorem storage (d : D → Nat) (a : A → Nat) (b : B → Nat) (f : A → B)
    (h : ∀ x, b (f x) = a x) (x : Except D A) :
    slot d b (x.map f) = slot d a x := by
  cases x <;> simp [slot,Except.map,h]

-- A plain function receiving an arbitrary D cannot infer how an author
-- intends to raise it. Even the observable answer can depend on the adapter.
def via (x : Except D A) (f : D → Thrown E F) : Run E F A := release (x.mapError f)
theorem choice (d : D) (f g : D → Thrown E F) :
    via (.error d : Except D A) f = via (.error d : Except D A) g ↔ f d = g d := by
  change release (.error (f d) : Saved E F A) = release (.error (g d) : Saved E F A) ↔ _
  cases f d <;> cases g d <;> simp [release]

-- Having a pure value of type Result(a) says nothing about whether
-- its constructor was reached through the handler.
theorem origin (e : E) : capture (F:=F) (A:=A) ([],.raised e) =
    pureRun (.error (.inl e)) := rfl

-- A representation with only expected payloads makes the converse universal.
def embed (r : Except E A) : Saved E F A := r.mapError Sum.inl
theorem restricted (r : Except E A) :
    capture (F:=F) (release (embed r)) = pureRun (embed r) := by
  apply (converse _).mpr
  cases r <;> trivial
end Laws
