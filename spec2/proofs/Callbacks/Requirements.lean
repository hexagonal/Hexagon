import Calls.Diamond
import Callbacks.FinalCalls
namespace CallStudy
namespace Requirements
open Diamond Spine
-- Numeric requirements after expanding abbreviations and following bases.
-- 0,1,2,3 are Nat, Int, Dec, Rat. No origin bit in this representation.
def base : Cap → Option T
  | .num => some 0
  | .signed => some 1
  | .decimal => some 2
  | .frac => some 3
  | _ => none

def ty (x : T) : Ty :=
  match x.val with
  | 0 => .nat
  | 1 => .int
  | 2 => .dec
  | _ => .rat

def enough (c : Cap) (t : Ty) := Meets (cap t) c = true
def least (c : Cap) (m : Ty) := enough c m ∧ ∀ t, enough c t → Wide m t

local instance (u v : Ty) : Decidable (Wide u v) := by
  unfold Wide; cases u <;> infer_instance

theorem view : ∀ x y : T, Wide (ty x) (ty y) ↔ x ≤ y := by decide

theorem represents (c m) (h : base c = some m) (t) :
    enough c t ↔ Wide (ty m) t := by
  cases c <;> simp [base] at h <;> subst m <;> rfl

theorem leastBase (c m) (h : base c = some m) : least c (ty m) :=
  ⟨(represents c m h _).mpr (self _),fun t => (represents c m h t).mp⟩

-- Open user types matter. A constraint on numeral interpretation
-- or on ring operations alone does not single out a least scalar.
theorem absent (c) (e : base c = none) : ¬ ∃ t, least c t := by
  rintro ⟨t,h,k⟩
  have a := k (.user 0 .ring) (by cases c <;> first | rfl | contradiction)
  have b := k (.user 1 .ring) (by cases c <;> first | rfl | contradiction)
  cases t <;> simp [Wide,cap,Meets] at a b
  grind

def normal : List Cap → Cap
  | [] => .any
  | c::cs => join c (normal cs)
theorem normalOk (cs t) : enough (normal cs) t ↔ ∀ c ∈ cs, enough c t := by
  induction cs with
  | nil => simp [normal,enough,Meets]
  | cons c cs ih =>
    unfold enough at *
    rw [normal,join_ok,ih,List.forall_mem_cons]

theorem unique (c d : Cap) (h : ∀ t, enough c t ↔ enough d t) : c = d := by
  have same (u : Cap) : Meets u c = Meets u d :=
    Bool.eq_iff_iff.mpr (h (.user 3 u))
  have u := same c
  have v := same d
  clear same h
  revert u v
  cases c <;> cases d <;> decide

theorem byMeaning (cs ds : List Cap)
    (h : ∀ t, (∀ c ∈ cs, enough c t) ↔ (∀ c ∈ ds, enough c t)) :
    base (normal cs) = base (normal ds) := by
  rw [unique (normal cs) (normal ds) (fun t => by rw [normalOk,normalOk,h])]

theorem fromInteger : base (normal [.ring,.num]) = base (normal [.signed]) := by
  apply byMeaning
  intro t
  simp [enough,diamond]

theorem minimumWith (c m) (h : base c = some m) (P : Ty → Prop) (p : P (ty m)) :
    (enough c (ty m) ∧ P (ty m)) ∧ ∀ v, enough c v ∧ P v → Wide (ty m) v :=
  ⟨⟨(leastBase _ _ h).1,p⟩,fun _ k => (leastBase _ _ h).2 _ k.1⟩

theorem scalarRequests (c m) (h : base c = some m) (v : Ty)
    (k : enough c v) (rs : List Ty) (w : ∀ r ∈ rs, Wide v r) :
    ∀ r ∈ rs, Wide (ty m) r := fun r i => closed ((represents c m h v).mp k) (w r i)
#guard base (normal [.num,.negatable]) == some 1
#guard base (normal [.num,.semi]) == some 0
#guard base (normal [.semi]) == none
#guard base (normal [.ring]) == none
#guard base (normal [.decimal,.frac]) == some 3
end Requirements
end CallStudy
