namespace Dep.Schedule
namespace Guard
variable {X K : Type}

-- X ranges over solutions of the local equations with the captured inputs fixed.
-- key projects only the part that would change from fresh to shared.
def Fixed (body : X → Prop) (key : X → K) :=
  ∀ x y, body x → body y → key x = key y

-- Observations (including the answer reported at a given use) can be
-- incorporated in each demand. Include a witness even for no uses.
def Fresh (body : X → Prop) (key : X → K) (uses : List (K → Prop)) :=
  (∃ x, body x) ∧ ∀ u ∈ uses, ∃ x, body x ∧ u (key x)

def Shared (body : X → Prop) (key : X → K) (uses : List (K → Prop)) :=
  ∃ x, body x ∧ ∀ u ∈ uses, u (key x)

theorem fixed_iff {body : X → Prop} {key : X → K} :
    Fixed body key ↔ ∀ uses, Fresh body key uses ↔ Shared body key uses := by
  constructor
  · intro rigid uses
    constructor
    · rintro ⟨⟨x,hx⟩,each⟩
      refine ⟨x,hx,?_⟩
      intro u hu
      obtain ⟨y,hy,uy⟩ := each u hu
      rwa [rigid x y hx hy]
    · rintro ⟨x,hx,all⟩
      exact ⟨⟨x,hx⟩,fun u hu => ⟨x,hx,all u hu⟩⟩
  · intro eq x y hx hy
    let u : K → Prop := fun z => z = key x
    let v : K → Prop := fun z => z = key y
    have fresh : Fresh body key [u,v] := by
      refine ⟨⟨x,hx⟩,?_⟩
      intro w hw
      simp only [List.mem_cons, List.not_mem_nil, or_false] at hw
      rcases hw with rfl|rfl
      · exact ⟨x,hx,rfl⟩
      · exact ⟨y,hy,rfl⟩
    obtain ⟨z,_,both⟩ := (eq _).mp fresh
    exact (show key z = key x from both u (by simp)).symm.trans (both v (by simp))

theorem all_keys {body : X → Prop} {keys : List (X → K)} :
    Fixed body (fun x => keys.map (fun f => f x)) ↔ ∀ f ∈ keys, Fixed body f := by
  constructor
  · intro h f hf x y hx hy
    exact List.map_inj_left.mp (h x y hx hy) f hf
  · intro h x y hx hy
    exact List.map_inj_left.mpr fun f hf => h f hf x y hx hy

theorem more_internal_facts {body : X → Prop} {key : X → K}
    (fixed : Fixed body key) (fact : X → Prop) :
    Fixed (fun x => body x ∧ fact x) key :=
  fun x y hx hy => fixed x y hx.1 hy.1

-- The helper's outer answer type can be constant even if one inner binding
-- changes from two instantiations to one. The later demand masks the difference.
inductive NumTy where | nat | rat deriving DecidableEq
open NumTy
def anyTy : NumTy → Prop := fun _ => True
def needsRat : NumTy → Prop := fun t => t = rat

theorem masked :
    Fixed anyTy (fun _ => "String") ∧ ¬ Fixed anyTy id ∧
    Fixed (fun t => anyTy t ∧ needsRat t) id := by
  refine ⟨fun _ _ _ _ => rfl, fun h => ?_, fun _ _ hx hy => hx.2.trans hy.2.symm⟩
  have bad : nat = rat := h nat rat trivial trivial
  cases bad

-- Independent ground equations can decide a formerly open answer.
theorem bothOrders :
    Fixed (fun t => anyTy t ∧ needsRat t) id ∧
    Fixed (fun t => needsRat t ∧ anyTy t) id :=
  ⟨masked.2.2, fun _ _ hx hy => hx.1.trans hy.1.symm⟩

-- A covariant Slot(a) = Empty | Full(a). Both uses read the same empty
-- value. Their fallbacks have different displays at different instantiations.
inductive Slot (α : Type) where | empty | full (value : α)
def valueOr {α : Type} (s : Slot α) (fallback : α) :=
  match s with | .empty => fallback | .full a => a
def one (t : NumTy) : String := match t with | .nat => "1" | .rat => "1/1"
def display (t : NumTy) := valueOr .empty (one t)
def result (share : Bool) := display (if share then rat else nat)

theorem changed :
    result false = "1" ∧ result true = "1/1" ∧ result false ≠ result true := by decide

-- A delayed call crosses a list of nested binding edges, inner first.
-- Function edges and value edges both carry evidence. On paths crossing
-- no function, the proposed additional gate is inactive.
structure Edge (X K : Type) where
  fn : Bool
  body : X → Prop
  key : X → K
def Safe (p : List (Edge X K)) :=
  (∃ e ∈ p, e.fn = true) → ∀ e ∈ p, Fixed e.body e.key

theorem path_iff (p : List (Edge X K)) :
    Safe p ↔ ((∃ e ∈ p, e.fn = true) → ∀ e ∈ p, ∀ uses,
      Fresh e.body e.key uses ↔ Shared e.body e.key uses) := by
  constructor
  · intro h f e he
    exact fixed_iff.mp (h f e he)
  · intro h f e he
    exact fixed_iff.mpr (h f e he)

def inner : Edge NumTy NumTy := ⟨false,anyTy,id⟩
def outer : Edge NumTy NumTy := ⟨true,anyTy,fun _ => nat⟩

theorem missed :
    Safe [inner] ∧ Safe [outer] ∧ ¬ Safe [inner,outer] := by
  refine ⟨?_,?_,?_⟩
  · simp [Safe,inner]
  · intro _ e he
    have : e = outer := by simpa using he
    subst e
    exact fun _ _ _ _ => rfl
  · intro h
    exact masked.2.1 (h ⟨outer,by simp,rfl⟩ inner (by simp))

end Guard
end Dep.Schedule
