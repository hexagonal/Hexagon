import EffectInference.Bounds
namespace Dep.Schedule
open Dep.Param
variable {n b k : Nat}

-- Maximum inputs at the definition justify the written mark. The *row*
-- must survive publication because two equal marks need not agree later.
def tracks : Interface 1 := fun _ => ⟨false, single 0⟩
def acts : Interface 1 := fun _ => ⟨true, zero⟩
def full : Inputs 1 := fun _ => allOn
def noneActive : Inputs 1 := fun _ => zero

theorem sameMark :
    call tracks full .bang ∧ call acts full .bang ∧
    call tracks noneActive .bare ∧ ¬ call acts noneActive .bare ∧
    ¬ call tracks noneActive .bang ∧ call acts noneActive .bang := by decide

theorem noGuess : ¬ ∃ predict : Mark → Bool,
    ∀ f : Interface 1, call f full .bang → predict .bang = call f noneActive .bare := by
  rintro ⟨p, ok⟩
  have a := ok tracks sameMark.1
  have d := ok acts sameMark.2.1
  have e := a.symm.trans d
  revert e; decide
-- For one axis, a resolved method contributes a row and its actual
-- maximum input expressions. Its bit must agree in both directions.
structure Use (n b k : Nat) where
  caps : Fin n → Code b
  body : E n b k
  mark : Bool

def checkAt (u : Use n b k) : Test n b k :=
  if u.mark then ⟨u.caps,.const true,u.body⟩ else ⟨u.caps,u.body,.const false⟩

def agrees (g : G n b k) (p : Env b) (u : Use n b k) :=
  (row g u.body u.caps).run p = u.mark

theorem exactUse (g : G n b k) (p : Env b) (u : Use n b k) :
    valid [compile g (checkAt u)] p ↔ agrees g p u := by
  cases h : u.mark <;>
    simp [valid,compile,checkAt,h,agrees,rowSpec,freeze,Recur.eval]

def obligations (g : G n b k) (us : List (Use n b k)) (rest : Rules b) :=
  rest ++ us.map (fun u => compile g (checkAt u))

theorem everyUse (g : G n b k) (us : List (Use n b k)) (rest : Rules b) (p : Env b) :
    valid (obligations g us rest) p ↔ valid rest p ∧ ∀ u ∈ us, agrees g p u := by
  constructor
  · intro h
    refine ⟨fun e m => h e (List.mem_append_left _ m), ?_⟩
    intro u m
    apply (exactUse g p u).mp
    intro e em
    rw [List.mem_singleton] at em
    subst e
    exact h _ (List.mem_append_right _ (List.mem_map_of_mem (f := fun u => compile g (checkAt u)) m))
  · rintro ⟨old,new⟩ e m
    rcases List.mem_append.mp m with a|a
    · exact old e a
    obtain ⟨u,mu,rfl⟩ := List.mem_map.mp a
    exact (exactUse g p u).mpr (new u mu) _ (by simp)

theorem completeCheck (g : G n b k) (us : List (Use n b k)) (rest : Rules b) :
    accepts (obligations g us rest) ↔ ∃ p, valid rest p ∧ ∀ u ∈ us, agrees g p u := by
  simp only [decides,everyUse]

theorem principal (g : G n b k) (us : List (Use n b k)) (rest : Rules b) (p : Env b)
    (h : valid rest p ∧ ∀ u ∈ us, agrees g p u) :
    let q := pick (obligations g us rest)
    (valid rest q ∧ ∀ u ∈ us, agrees g q u) ∧ Slots.le p q := by
  have r := greatest _ p ((everyUse _ _ _ _).mpr h)
  exact ⟨(everyUse _ _ _ _).mp r.1,r.2⟩


-- Finite resolved dependencies. A lookup is stable across ordinary
-- instantiations if all positions it reads are fixed in the environment.
-- A finite mask characterises the *uniform* guarantee over all lookups.
def agreeOn (s x y : Env n) := ∀ i, s i → x i = y i
def readsOnly (s : Env n) (f : Rule n) :=
  ∀ x y, agreeOn s x y → f x = f y

theorem shareIff (needs shared : Env n) :
    Slots.le needs shared ↔ ∀ f, readsOnly needs f → readsOnly shared f := by
  constructor
  · intro sub f h x y a
    exact h x y (fun i hi => a i (sub i hi))
  · intro h i need
    have same := h (fun v => v i) (fun _ _ eq => eq i need) shared allOn
      (fun _ eq => eq)
    exact same

-- Fixed site identities and solved ordinary inputs. Instantiate a
-- pending method once after the outer head is known. The callee's row
-- is assigned to an equation referenced by act. The call's actual
-- argument flows into that equation, even when the local mark was loud.
def helper (method : E 1 0 2) : G 1 0 2 := fun i =>
  if i = 0 then .call 1 E.arg else method
def usage (i : Fin 2) (mark : Bool) : Use 1 0 2 :=
  ⟨fun _ => ⟨true,zero⟩, .call i E.arg, mark⟩
def accepted (method : E 1 0 2) (us : List (Use 1 0 2)) :=
  accepts (obligations (helper method) us [])
def invoked : List (Use 1 0 2) := [usage 1 true,usage 0 true]

theorem afterResolution :
    accepted (.arg 0) invoked ∧ accepted (.const true) invoked ∧
    (Param.publish (helper (.arg 0)) 0 zero).run zero = false ∧
    (Param.publish (helper (.const true)) 0 zero).run zero = true := by decide

-- All method calls still get checked if there are no references to
-- the helper from outside. Both missing and surplus marks are errors.
theorem unused :
    ¬ accepted (.const true) [usage 1 false] ∧
    ¬ accepted (.const false) [usage 1 true] ∧
    accepted (.const false) [usage 1 false] ∧
    accepted (.arg 0) [usage 1 true] := by decide

end Dep.Schedule
