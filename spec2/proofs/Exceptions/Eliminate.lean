import Exceptions.Bridge
namespace Eliminate
open Bridge
variable {E F A B C : Type}

-- Independent reference semantics. The normal continuation and the
-- exceptional continuation both run outside the protected computation.
def route (m : Run E F A) (ok : A → Run E F B)
    (bad : Thrown E F → Run E F B) : Run E F B :=
  match m with
  | (t,.ret a) => (t ++ (ok a).1,(ok a).2)
  | (t,.raised e) => (t ++ (bad (.inl e)).1,(bad (.inl e)).2)
  | (t,.fault f) => (t ++ (bad (.inr f)).1,(bad (.inr f)).2)
  | (t,.diverged) => (t,.diverged)

def propagate (v : Thrown E F) : Run E F B := release (.error v)

-- Internal observation only. Capture in the source language leaves faults alone.
def inspect (m : Run E F A) : Run E F (Saved E F A) :=
  (m.1,match m.2 with
    | .ret a => .ret (.ok a)
    | .raised e => .ret (.error (.inl e))
    | .fault f => .ret (.error (.inr f))
    | .diverged => .diverged)

def choose (ok : A → Run E F B) (bad : Thrown E F → Run E F B) :
    Saved E F A → Run E F B
  | .ok a => ok a
  | .error x => bad x

theorem lower (m : Run E F A) (ok : A → Run E F B) (bad : Thrown E F → Run E F B) :
    route m ok bad = next (inspect m) (choose ok bad) := by
  rcases m with ⟨t,o⟩
  cases o <;> rfl

theorem emptyCatch (m : Run E F A) (ok : A → Run E F B) :
    route m ok propagate = next m ok := by
  rcases m with ⟨t,o⟩
  cases o <;> simp [route,propagate,release,next]

theorem inspectRoundTrip (m : Run E F A) : next (inspect m) release = m := by
  rcases m with ⟨t,o⟩
  cases o <;> simp [next,inspect,pureRun,release]

-- Exactly when ordinary attempt suffices, even for a handler that
-- inspects fault names and might do work before throwing them again.
theorem attemptBoundary (ok : A → Run E F B) (bad : Thrown E F → Run E F B) :
    (∀ m, route m ok bad = next (capture m) (choose ok bad)) ↔
    (∀ f, bad (.inr f) = propagate (.inr f)) := by
  constructor
  · intro h f
    have q := h ([],.fault f)
    simp [route,capture,next] at q
    exact Prod.ext q.1 q.2
  · rintro h ⟨t,o⟩
    cases o <;> simp [route,next,capture,choose,h,propagate,release]

-- Compare the subject-only catch to putting a try around the whole match.
def wide (m : Run E F A) (ok : A → Run E F B)
    (bad : Thrown E F → Run E F B) := route (next m ok) pureRun bad

theorem widenedScope (ok : A → Run E F B) (bad : Thrown E F → Run E F B) :
    (∀ m, route m ok bad = wide m ok bad) ↔
      (∀ a, ok a = route (ok a) pureRun bad) := by
  constructor
  · intro h a
    simpa [wide,next,pureRun,route] using h ([],.ret a)
  · rintro h ⟨t,o⟩
    cases o with
    | ret a =>
      specialize h a
      unfold wide
      cases w : ok a with
      | mk tr out =>
        rw [w] at h
        have join := congrArg (fun r : Run E F B => (t ++ r.1,r.2)) h
        cases out <;> simp [route,next,w,pureRun,List.append_assoc] at join ⊢ <;> exact join
    | _ => rfl


-- Only the input's expected-failure contribution can be discharged.
-- handler may be a composite dispatcher with tests, guards and rethrow.
theorem effectBound (m : Run E F A) (ok : A → Run E F B) (bad : Thrown E F → Run E F B)
    (base arms covered : Prop)
    (hm : raises m → base)
    (hn : ∀ a, raises (ok a) → arms)
    (he : ∀ e, raises (bad (.inl e)) → arms ∨ ¬ covered)
    (hf : ∀ f, raises (bad (.inr f)) → arms) :
    raises (route m ok bad) → arms ∨ (base ∧ ¬ covered) := by
  rcases m with ⟨t,o⟩
  cases o with
  | ret a => exact fun h => Or.inl (hn a h)
  | raised e =>
    intro h
    exact (he e h).imp_right (fun v => ⟨hm ⟨e,rfl⟩,v⟩)
  | fault f => exact fun h => Or.inl (hf f h)
  | diverged => simp [raises,route]

def raisedData (e : E) : Run E F (Saved E F A) := pureRun (.error (.inl e))
theorem returned (e : E) (ok : Saved E F A → Run E F B) (bad : Thrown E F → Run E F B) :
    route (raisedData e) ok bad = ok (.error (.inl e)) := by
  simp [route,raisedData,pureRun]

def sample : Run Nat Nat Nat := ([1],.ret 0)
def explode (_ : Nat) : Run Nat Nat Nat := ([2],.raised 4)
def recover (_ : Thrown Nat Nat) : Run Nat Nat Nat := ([3],.ret 7)
#guard route sample explode recover == ([1,2],.raised 4)
#guard wide sample explode recover == ([1,2,3],.ret 7)
#guard route ([1],.fault 3) explode recover == ([1,3],.ret 7)
#guard next (capture ([1],.fault 3)) (choose explode recover) == ([1],.fault 3)
#guard route sample explode (fun _ => ([3],.raised 9)) == ([1,2],.raised 4)
end Eliminate
