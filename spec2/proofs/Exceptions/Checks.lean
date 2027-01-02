import Exceptions.Cycles

namespace Dep.Assumption.Checks

def emptyDefs : Defs 1 0 := fun i => Fin.elim0 i
def invoke : Body 1 0 := .invoke 0
def cap (w f : Bool) : Inputs 1
  | .world => fun _ => w
  | .failure => fun _ => f

-- The contract on the returned thunk forces silence outside the protection.
-- Test admission independently of the written inner call mark.
def quiet (w f : Bool) :=
  bits (infer emptyDefs (guarded invoke)) (cap w f) = (false,false) ∧
  report emptyDefs invoke .failure (cap w f .failure)

theorem input (w f : Bool) :
    bits (infer emptyDefs invoke) (cap w f) = (w,f) := by
  simp [bits,use,infer,publish,report,invoke,Body.lower,Effects.eval,pad,cap]

theorem onePossible (w f : Bool) : quiet w f ↔ w = false ∧ f = true := by
  have h := congrArg Prod.fst (input w f)
  change use (infer emptyDefs invoke) (cap w f) .world = w at h
  unfold quiet
  rw [summary,h]
  simp [report,invoke,Body.lower,Effects.eval,pad,cap]

theorem mark (w f : Bool) (ok : quiet w f) :
    call (infer emptyDefs invoke) (cap w f) .fail ∧
    ¬ call (infer emptyDefs invoke) (cap w f) .bang := by
  obtain ⟨rfl,rfl⟩ := (onePossible w f).mp ok
  rw [call_iff,call_iff,input]
  decide

-- The single argument supplied to a written follower is its only source.
def follower : Interface 1 := fun _ => ⟨false,allOn⟩

theorem following (w f : Bool) : symbolic follower (cap w f) .failure = f := by
  apply Bool.eq_iff_iff.mpr
  change anyOn (cap w f .failure) ↔ _
  rw [any_iff]
  exact ⟨fun ⟨_,h⟩ => h,fun h => ⟨0,h⟩⟩

-- A protects B. B can fail directly, or call A. Only A discharges.
def sourced : Defs 0 2 := fun i => if i = 0 then guarded (.recur 1)
    else .either (.prim ⟨[],.raised⟩) (.recur 0)

theorem sibling (x : Env 0) :
    report sourced (.recur 1) .failure x = true ∧
    report sourced (.recur 0) .failure x = false := by
  constructor
  · rw [← inGroup]
    simp [sourced,report,Body.lower,Effects.eval,Obs.bit]
  · exact recursive sourced (.recur 1) 0 rfl x

end Dep.Assumption.Checks
