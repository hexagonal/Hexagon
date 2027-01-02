import Exceptions.Bridge
import Effects.Verdict

namespace Dep.Assumption
open Bridge
variable {E F A B : Type} {n k : Nat}

-- Fault values include the constructor chosen by wrap. In particular it
-- is possible for a user to raise a value in its image directly.
def guardRun (wrap : E → F) (m : Run E F A) : Run E F A :=
  (m.1, match m.2 with
    | .raised e => .fault (wrap e)
    | x => x)

theorem outcomes (wrap : E → F) (m : Run E F A) :
    (guardRun wrap m).1 = m.1 ∧
    (∀ a, (guardRun wrap m).2 = .ret a ↔ m.2 = .ret a) ∧
    (∀ f, (guardRun wrap m).2 = .fault f ↔
      m.2 = .fault f ∨ ∃ e, m.2 = .raised e ∧ wrap e = f) ∧
    ((guardRun wrap m).2 = .diverged ↔ m.2 = .diverged) ∧
    ¬ raises (guardRun wrap m) := by
  rcases m with ⟨tr,x⟩
  cases x <;> simp [guardRun,raises]

theorem unchanged (wrap : E → F) (m : Run E F A) :
    guardRun wrap m = m ↔ ¬ raises m := by
  rcases m with ⟨tr,x⟩
  cases x <;> simp [guardRun,raises]

theorem whole (wrap : E → F) (m : Run E F A) (f : A → Run E F B) :
    guardRun wrap (next m f) = next (guardRun wrap m) (fun a => guardRun wrap (f a)) := by
  rcases m with ⟨tr,x⟩
  cases x <;> rfl

-- The outside continuation occurs after protection has ended.
theorem scope (wrap : E → F) (e : E) (tr : List Nat) :
    let failed : Run E F Unit := (tr,.raised e)
    guardRun wrap (next failed pureRun) ≠ next failed (fun a => guardRun wrap (pureRun a)) := by
  simp [guardRun,next]

def convertFailure (wrap : E → F) : Saved E F A → Run E F A
  | .ok a => pureRun a
  | .error (.inl e) => ([],.fault (wrap e))
  | .error (.inr f) => ([],.fault f)

theorem viaCapture (wrap : E → F) (m : Run E F A) :
    next (capture m) (convertFailure wrap) = guardRun wrap m := by
  rcases m with ⟨tr,x⟩
  cases x <;> simp [next,capture,convertFailure,guardRun,pureRun]

theorem noOrigin (wrap : E → F) (e : E) (tr : List Nat) :
    guardRun wrap ((tr,.raised e) : Run E F A) =
    guardRun wrap ((tr,.fault (wrap e)) : Run E F A) := rfl

theorem recoverCause (wrap : E → F) (read : F → Option E)
    (law : ∀ e, read (wrap e) = some e) (e : E) (tr : List Nat) :
    ∃ f, guardRun wrap ((tr,.raised e) : Run E F A) = (tr,.fault f) ∧
       read f = some e := ⟨wrap e,rfl,law e⟩

-- Static interpretation. A total expected-only catch and a faulting
-- handler with no additional world or expected effects.
def guarded (p : Body n k) : Body n k :=
  .protect true p (.prim ⟨[],.fault⟩)

theorem summary (g : Defs n k) (p : Body n k) (a : Inputs n) :
    bits (infer g (guarded p)) a = (use (infer g p) a .world,false) := by
  simp only [bits,use,infer,publish]
  simp [report,guarded,Body.lower,Effects.eval,Obs.bit]

theorem caller (g : Defs n k) (p : Body n k) (a : Inputs n) (m : Mark) :
    call (infer g (guarded p)) a m ↔
      m = (if use (infer g p) a .world then .world else .bare) := by
  rw [call_iff,summary]
  cases use (infer g p) a .world <;> cases m <;> decide

-- Assume an already determined, admissible maximum on the failure axis.
-- The positive requirement checks it but adds no failure source.
theorem admitted (g : Defs n k) (p : Body n k) (cap : Env n) :
    report g p .failure cap ↔
      ∃ x, (∀ i, x i → cap i) ∧ report g p .failure x := by
  constructor
  · exact fun h => ⟨cap,fun _ => id,h⟩
  · rintro ⟨x,le,h⟩
    exact monotone _ (affine g p .failure) x cap le h

theorem noSecond (g : Defs n k) (p : Body n k) (cap : Env n) :
    report g (guarded p) .failure cap = false := by
  simp [report,guarded,Body.lower,Effects.eval,Obs.bit]

theorem recursive (g : Defs n k) (p : Body n k) (j : Fin k)
    (h : g j = guarded p) (cap : Env n) :
    report g (.recur j) .failure cap = false := by
  rw [← inGroup,h,noSecond]

theorem sourceFree (g : Defs n k) (j : Fin k) (h : g j = guarded (.recur j)) (cap : Env n) :
    ¬ report g (.recur j) .failure cap := by
  rw [recursive g _ j h]; decide

-- Erase the payload only for the effect calculation. An actual expected
-- failure has a corresponding handler run. Existing faults pass directly.
def erase (m : Run E F A) : Obs :=
  ⟨m.1,match m.2 with
    | .ret _ => .done
    | .raised _ => .raised
    | .fault _ => .fault
    | .diverged => .paused⟩

theorem operational (wrap : E → F) (m : Run E F A)
    {g : Defs n k} {cb : Allowed n} {p : Body n k}
    (h : Runs g cb p (erase m)) :
    Runs g cb (guarded p) (erase (guardRun wrap m)) := by
  rcases m with ⟨tr,x⟩
  cases x with
  | raised e =>
    have step : Runs g cb (guarded p) ((Obs.mk tr .raised).thenDo ⟨[],.fault⟩) :=
      .caught h rfl .primitive
    simpa [erase,guardRun,Obs.thenDo] using step
  | ret | fault | diverged => exact .pass h (by intro _; simp [erase,guardRun])

end Dep.Assumption
