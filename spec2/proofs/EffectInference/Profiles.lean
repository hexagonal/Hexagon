import EffectInference.Flow
namespace Dep.Ties
open Dep.Review
variable {n m : Nat}

-- A fixed formal receiver site. The interface records the permission
-- on its invocation and the summaries of everything handed to it.
structure Site (n m : Nat) where
  bit : Fin n
  args : Fin m → Code n

def demand (s : Site n m) (x : Env n) : Env m := fun j => (s.args j).run x
def measure (s : Site n m) (p : Port m) (x : Env n) := p.effect.run (demand s x)
def fitsSite (s : Site n m) (p : Port m) (x : Env n) :=
  Slots.le (demand s x) p.admits ∧ (measure s p x → x s.bit)

theorem growth (s : Site n m) {x y : Env n} (le : Slots.le x y) :
    Slots.le (demand s x) (demand s y) :=
  fun j => monotone _ (codeAdd (s.args j)) _ _ le

theorem upper (s : Site n m) (p : Port m) {x y : Env n} (le : Slots.le x y) :
    measure s p x → measure s p y := monotone _ (codeAdd p.effect) _ _ (growth s le)

theorem additive (s : Site n m) (p : Port m) : Additive (measure s p) :=
  subst _ (codeAdd p.effect) _ (fun j => codeAdd (s.args j))

-- The accepting domain is checked contravariantly. Each forbidden
-- input forces silence on its suppliers. The receiver's actual
-- behaviour at the formal maximum must fit its invocation bit.
def attach (s : Site n m) (p : Port m) : Scheme n :=
  ⟨⟨encode (measure s p), some s.bit⟩ ::
    (((List.finRange m).filter fun j => !p.admits j).map fun j => ⟨s.args j,none⟩),[]⟩

theorem interface (s : Site n m) (p : Port m) (x : Env n) :
    valid (attach s p) x ↔ fitsSite s p x := by
  simp [valid,attach,respectsEdge,limit, fitsSite,Slots.le,demand,
    reconstruct _ (additive s p)]
  grind

-- One actual at each independent site. 'plus' permits arbitrary lists
-- of sites and direct effect lower bounds in the same scheme.
theorem unionOfCallers (body : Scheme n) (s : Site n m) (p : Port m) :
    check (plus body (attach s p)) (top (plus body (attach s p))) ↔
      ∃ x, valid body x ∧ fitsSite s p x := by
  simp only [caller,interface]

theorem unchanged (body extra : Scheme n) (v : valid body (top body))
    (fit : valid extra (top body)) : top (plus body extra) = top body := by
  have w := (merged body extra _).mpr ⟨v,fit⟩
  have t := ((merged body extra _).mp (greatest _ w)).1
  funext i
  exact Bool.eq_iff_iff.mpr ⟨retained _ t n i, retained _ w n i⟩

-- For fixed caller domains and dependencies, changing only lower
-- demands (including actual effect bits) cannot select a new profile.
theorem fixedProfile (s t : Scheme n) (e : s.edges = t.edges) : top s = top t := by
  have aux (k : Nat) : iter s k = iter t k := by
    induction k with
    | zero => rfl
    | succ k ih => funext i; simp only [iter,ih,trim,e]
  exact aux n

-- Whichever alternative static typing served this caller, the chosen
-- measure covers it. A call mark must not select the alternative.
theorem covers (a : Scheme n) {x : Env n} (h : valid a x) (s : Site n m) (p : Port m) :
    measure s p x → measure s p (top a) := upper s p (retained a h n)

theorem safe (s : Site n m) (p : Port m) {x : Env n} (ok : fitsSite s p x)
    {actual : Env m} (within : Slots.le actual (demand s x)) :
    Slots.le actual p.admits ∧ (p.effect.run actual → x s.bit) :=
  ⟨fun j h => ok.1 j (within j h),fun a => ok.2 (monotone _ (codeAdd p.effect) _ _ within a)⟩

-- hand(g,h) = keep(h) followed by g!(h). h occupies bit 0, g bit 1.
def col (i : Fin 2) : Code 2 := ⟨false,single i⟩
def hand : Scheme 2 := ⟨[],[col 1]⟩
def site : Site 2 1 := ⟨1,fun _ => col 0⟩
def runner : Port 1 := ⟨fun _ => true,⟨false,fun _ => true⟩⟩
def strict : Port 1 := ⟨fun _ => false,⟨false,fun _ => true⟩⟩
def input (p : Port 1) (acts : Bool) : Scheme 2 :=
  plus (attach site p) ⟨[],if acts then [col 0] else []⟩
end Dep.Ties

namespace Dep.Ties
open Dep.Review
variable {n m : Nat}

-- Least uniform answer over all admissible typings, for any additive
-- observation of their profile (actual invocation effects included).
theorem envelope (s : Scheme n) (q : Rule n) (add : Additive q) {x : Env n}
    (v : valid s x) (bound : Bool) :
    (q (top s) → bound) ↔ ∀ y, valid s y → q y → bound := by
  exact ⟨fun h y u a => h (monotone _ add y _ (retained s u n) a),
    fun h => h _ (greatest s v)⟩

-- The fixed-domain fragment is preserved exactly.
def direct (lo hi : Env n) (rs : List (Boundary.Request n)) : Scheme n :=
  ⟨((List.finRange n).filter (fun i => !hi i) |>.map fun i => ⟨⟨false,single i⟩,none⟩) ++
    ((rs.filter fun r => !r.mark).map fun r => ⟨r.row,none⟩),
   ((List.finRange n).filter lo |>.map fun i => ⟨false,single i⟩) ++
    ((rs.filter fun r => r.mark).map fun r => r.row)⟩

theorem directIff (lo hi x : Env n) (rs : List (Boundary.Request n)) :
    valid (direct lo hi rs) x ↔ Boundary.validCaps lo hi rs x := by
  have colRun (i : Fin n) : (Code.mk false (single i)).run x = x i := by
    apply Bool.eq_iff_iff.mpr
    simp [run_iff,single]
  simp [valid,direct,respectsEdge,limit,Boundary.validCaps,Slots.le, or_imp, forall_and, colRun]
  constructor
  · rintro ⟨⟨h,q⟩,l,a⟩
    refine ⟨l,fun i => by have := h i; grind,?_⟩
    intro r m
    cases b : r.mark
    · exact Bool.eq_false_iff.mpr (fun u => Bool.false_ne_true (q _ r m b rfl u))
    · exact a _ r m b rfl
  · rintro ⟨l,h,e⟩
    refine ⟨⟨fun i => by have := h i; grind,?_⟩,l,?_⟩
    · rintro _ r m b rfl
      simp [e r m,b]
    · rintro _ r m b rfl
      exact (e r m).trans b

theorem compatible (lo hi x : Env n) (rs : List (Boundary.Request n))
    (v : Boundary.validCaps lo hi rs x) :
    top (direct lo hi rs) = Boundary.greatest hi rs := by
  have a := Boundary.contains ((directIff _ _ _ _).mp
    (greatest _ ((directIff _ _ _ _).mpr v)))
  have b := retained _ ((directIff _ _ _ _).mpr (Boundary.resolves v)) n
  funext i
  exact Bool.eq_iff_iff.mpr ⟨a i,b i⟩

-- A shared variable needs one solution for every read. Fresh
-- instantiations of an immutable alias need only separate solutions.
def works (s : Scheme n) := check s (top s)
theorem sharing :
    works (plus hand (input runner true)) ∧ works (plus hand (input strict false)) ∧
    ¬ works (plus (plus hand (input runner true)) (input strict false)) ∧
    works (plus (plus hand (input runner false)) (input strict false)) ∧
    measure site runner (top (plus (plus hand (input runner false)) (input strict false))) =
      false := by decide
end Dep.Ties
