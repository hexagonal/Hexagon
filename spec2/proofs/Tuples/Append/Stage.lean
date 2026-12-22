import Tuples.Append.Instances

namespace AppendModel.Stage
open Visible Shape Authority Authority.Append Net Instances

-- Once a network has been discharged, an additional set of equations
-- (such as sharing restrictions) can be checked on its principal answer.
-- There is no need to re-run append inference or to choose a different
-- reading of an expression. No claim here about choosing these equations.
theorem carry (h : settled ps js) (more : Equations) :
    settled (ps ++ more) js := by
  intro ρ p
  exact h ρ ⟨((joined ..).mp p.1).1,p.2⟩

theorem residual (p : Principal ps js σ) (more : Equations) (ρ : Sub) :
    model (ps ++ more) js ρ ↔ model ps js ρ ∧ solves ρ (applyAll σ more) := by
  simp only [model,joined,substituted]
  constructor
  · rintro ⟨⟨a,b⟩,c⟩
    have e : act ρ ∘ σ = ρ := funext (p.2 ρ ⟨a,c⟩)
    exact ⟨⟨a,c⟩,by rw [e]; exact b⟩
  · rintro ⟨⟨a,c⟩,b⟩
    have e : act ρ ∘ σ = ρ := funext (p.2 ρ ⟨a,c⟩)
    rw [e] at b
    exact ⟨⟨a,b⟩,c⟩

theorem compose (p : Principal ps js σ) (q : Sharing.MGU (applyAll σ more) τ) :
    Principal (ps ++ more) js (act τ ∘ σ) := by
  constructor
  · have m := post p.1 τ
    exact ⟨(joined ..).mpr ⟨m.1,(substituted ..).mp q.1⟩,m.2⟩
  · intro ρ h i
    obtain ⟨base,extra⟩ := (residual p more ρ).mp h
    change act ρ (act τ (σ i)) = _
    rw [Sharing.fixed q extra,p.2 ρ base]

def extend (p : Principal ps js σ) (s : settled ps js) (more : Equations) :
    Net.Answer (ps ++ more) js :=
  match solve (applyAll σ more) with
  | .impossible bad => .impossible fun ρ h => bad ρ ((residual p more ρ).mp h).2
  | .ok τ good best =>
    let z := compose p (more := more) (τ := τ) ⟨good,best⟩
    .ok (act τ ∘ σ) (carry s more) z.1 z.2

theorem incremental (p : Principal ps js σ) (s : settled ps js) (more : Equations) :
    accepted (extend p s more) = solved (ps ++ more) js :=
  order (fun _ => Iff.rfl) (.refl _) _ _

-- Only width crosses this boundary: at two fresh instantiations all
-- printed component types may be different, yet their skeletons agree.
-- No payload type inferred at a use need flow back to the body.
theorem widthOnly (s : Sub) (xs : List Shape) :
    ∃ ys, act s (pack xs) = pack ys ∧ ys.length = xs.length :=
  ⟨_,mapped _ _,List.length_map _⟩

-- Realise the finite pattern for the motivating example. 0 is the
-- captured tuple. 10/11 belong only to the original. 2,3 are results.
def base : Job := ⟨hole 0,⟨hole 10,hole 11⟩⟩
def atBool : Job := ⟨hole 0,⟨atom 1,hole 2⟩⟩
def atText : Job := ⟨hole 0,⟨atom 2,hole 3⟩⟩
def report := [base,atBool,atText]
def pat := [(hole 2,pack [hole 4,hole 5])]
def body : Job := ⟨hole 0,⟨hole 1,hole 2⟩⟩
def copyAt (r arg : Shape) (ρ : Sub) : Sub
  | 0 => ρ 0
  | 1 => act ρ arg
  | 2 => act ρ r
  | _ => atom 0

theorem copyIff (ρ : Sub) (arg r : Shape) :
    holds (copyAt r arg ρ) body ↔ holds ρ ⟨hole 0,⟨arg,r⟩⟩ := by
  simp [holds,meaning,matchUse,body,act,copyAt]

theorem reportIff (ρ : Sub) : model pat report ρ ↔
    solves ρ pat ∧ holds (copyAt (hole 11) (hole 10) ρ) body ∧
    holds (copyAt (hole 2) (atom 1) ρ) body ∧ holds (copyAt (hole 3) (atom 2) ρ) body := by
  simp [model,report,base,atBool,atText,copyIff]

-- One pair pattern suffices, and fixes the shared prefix for the second
-- use and the unused generic body without pinning the body's payload.
theorem reportExact (ρ : Sub) : model pat report ρ ↔
    ρ 0 = pack [ρ 4] ∧ ρ 5 = atom 1 ∧ ρ 2 = pack [ρ 4,atom 1] ∧
    ρ 3 = pack [ρ 4,atom 2] ∧ ρ 11 = pack [ρ 4,ρ 10] := by
  have e (j : Job) : holds ρ j ↔ ∃ xs, act ρ j.src = pack xs ∧
      act ρ j.use.result = pack (xs ++ [act ρ j.use.payload]) := by
    simp [holds,meaning,matchUse]
  simp only [model,report,List.forall_mem_cons,List.not_mem_nil,false_implies,implies_true,
    and_true,e,pat,base,atBool,atText,solves,act,mapped,List.map_cons,List.map_nil]
  constructor
  · rintro ⟨pair,⟨a,ha,xa⟩,⟨b,hb,xb⟩,c,hc,xc⟩
    have v : [ρ 4,ρ 5] = b ++ [atom 1] := inject (by simpa [pack] using pair.symm.trans xb)
    have last := congrArg List.getLast? v
    have pre := congrArg List.dropLast v
    simp at last pre
    have p := inject (ha.symm.trans hb)
    have q := inject (hc.symm.trans hb)
    rw [p,←pre] at xa
    rw [q,←pre] at xc
    rw [←pre] at hb xb
    exact ⟨hb,last,xb,xc,xa⟩
  · rintro ⟨h,l,v,w,z⟩
    refine ⟨?_,⟨_,h,z⟩,⟨_,h,v⟩,_,h,w⟩
    simp [v,l,pack]

#guard solved pat report
#guard solved pat report.reverse
#guard !solved [] [base]
#guard !solved (pat ++ [(hole 3,pack [hole 6,atom 2,atom 2])]) report
end AppendModel.Stage
