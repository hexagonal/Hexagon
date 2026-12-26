import Matching.Coverage.Alternatives
namespace Check
open Visible
def outcome := Form.choice leaf (.leaf (.hole 0))
def success := Pat.left .wild
def failure := Pat.right .wild
def successOnly := [row success]
def noError : Sub := fun _ => .atom 10
def fresh : Sub := Shape.hole

-- Leaving out Failure is legal after the shared type has become Never.
-- A written Failure or fallback is retained. A duplicate is still shadowed.
theorem contrast :
    gap outcome (admitted noError) successOnly anyValue = none ∧
    gap outcome (admitted fresh) successOnly anyValue ≠ none ∧
    gap outcome structural successOnly (matchesShape failure) ≠ none ∧
    gap outcome structural successOnly anyValue ≠ none ∧
    gap outcome structural [row failure] (matchesShape failure) = none ∧
    gap outcome structural [row .wild] (matchesShape failure) = none := by decide

-- If redundancy used only live values, improving an emptiness proof could
-- invalidate an accepted fallback even when the fallback itself can match.
theorem fallback_regression :
    (gap outcome (admitted noError) [] anyValue).isSome ∧
    (gap outcome (admitted fresh) successOnly anyValue).isSome ∧
    gap outcome (admitted noError) successOnly anyValue = none := by decide

def legal (f : Form) (k : Shape → Bool) (rows : List Row) :=
  exhaustive f k rows ∧
  ∀ above r rest, rows = above ++ r :: rest → ¬ shadowed f above r.wins

theorem more_precision {f : Form} {rows : List Row} {k l : Shape → Bool}
    (smaller : ∀ t, l t → k t) (ok : legal f k rows) :
    legal f l rows :=
  ⟨no_gap_refines smaller ok.1,ok.2⟩

-- The policy never adds an equation. A different ordinary use can provide
-- the deciding equation, including inside an enclosing definition.
theorem open_rejected : ¬ check [] outcome successOnly := by
  rw [solver_check]
  exact fun h => contrast.2.1 (h.2 fresh trivial)

theorem shared_ok : check [(.hole 0,.atom 10)] outcome successOnly := by
  rw [solver_check]
  refine ⟨⟨noError,by simp [solves,act,noError]⟩,?_⟩
  intro σ ok
  have h : σ 0 = .atom 10 := ok.1
  change gap outcome (admitted σ) successOnly anyValue = none
  simp [gap,outcome,shapes,leaf,live,admitted,act,h,dead,
    successOnly,row,success,matchesShape,covers,anyValue]

-- An ill-typed written branch is still checked. 11 and 14 are distinct
-- result heads, even when its input payload has already become Never.
theorem disagreement :
    ¬ check [(.hole 0,.atom 10),(.atom 11,.atom 14)] outcome [row success,row failure] := by
  rw [solver_check]
  rintro ⟨⟨σ,h⟩,_⟩
  simp [solves,act] at h

-- (Option Never, Bool). A pair with Some is impossible. Both distinct
-- None payload paths are required and jointly suffice.
def nested := Form.product (.choice leaf (.leaf (.atom 10))) bit
def absent (p : Pat) := row (.pair (.left .wild) p)
theorem nested_shapes :
    gap nested (admitted fresh) [absent (.left .wild),absent (.right .wild)] anyValue = none ∧
    (gap nested (admitted fresh) [absent (.left .wild)] anyValue).isSome ∧
    (gap nested structural [absent (.left .wild),absent (.right .wild)] anyValue).isSome := by
  decide

-- A spelling of an impossible tag alone does not imply shadowing.
def emptyBoth := Form.choice (.leaf (.atom 10)) (.leaf (.atom 10))
theorem no_payload :
    gap emptyBoth (admitted fresh) [row failure] anyValue = none ∧
    (gap emptyBoth structural [] (matchesShape failure)).isSome := by decide

end Check
