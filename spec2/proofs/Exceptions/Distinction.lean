import Exceptions.Policies
namespace Distinction
open Binders Bridge Policies

-- Total identity at a root. The data wildcard inside the view
-- cannot give an ordinary catch alternative permission to see a fault.
theorem identityView (raised : Bool) (v : Val) :
    run raised v (.view id .any) = run raised v .any := by
  cases raised <;> simp [run]

-- Calling the view on every input and testing its component as data
-- would turn this same total identity into a catch-all for faults.
theorem lostGate (v : Val) (h : Binders.isFault v) :
    run false (id v) .any = some [] ∧ run true v (.view id .any) = none := by
  simp [run,h]

-- The claim is for this transformation: force the later view before
-- an earlier winner that has already been selected, ignoring its result.
-- It holds uniformly for all winner computations precisely when the
-- unused view evaluation returns normally with an empty trace.
variable {E F : Type}
theorem exactHoist (view : Run E F Bool) :
    (∀ winner : Run E F Unit, early winner view = hoist winner view) ↔
    (∃ b, view = pureRun b) := by
  constructor
  · intro h
    specialize h (pureRun ())
    rw [order] at h
    rcases view with ⟨t,o⟩
    cases o <;> simp_all [hoist,next,pureRun]
  · rintro ⟨b,rfl⟩ winner
    rw [order]
    simp [hoist,next,pureRun]

theorem silentTotal (winner : Run E F A) (v : Bool) :
    early winner (pureRun v) = hoist winner (pureRun v) := by
  rw [order]
  simp [hoist,next,pureRun]

def winner : Run Nat Nat Nat := pureRun 600
#guard early winner ([],.fault 1) == ([],.ret 600)
#guard hoist winner ([],.fault 1) == ([],.fault 1)
#guard early winner ([1],.ret true) == ([],.ret 600)
#guard hoist winner ([1],.ret true) == ([1],.ret 600)
#guard run true (.exn .fault 1 (.plain 0)) (.view id .any) == none
#guard run false (.exn .fault 1 (.plain 0)) (.view id .any) == some []
end Distinction
